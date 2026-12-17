class Note < ApplicationRecord
  acts_as_paranoid
  has_and_belongs_to_many :labels
  has_one_attached :image # legacy single image, still shown and removable
  has_many_attached :files

  COLORS = %w[White Red Orange Yellow Green Teal Blue Purple Pink Gray].freeze
  # Colours used by the original app. They stay valid so existing notes keep their look.
  LEGACY_COLORS = ['Pista-Green', 'AntiqueWhite', 'Blue Bell'].freeze
  KINDS = %w[text list].freeze

  MAX_FILES = 10
  MAX_FILE_SIZE = 10.megabytes
  ALLOWED_FILE_TYPES = %w[
    application/pdf text/plain text/csv
    application/msword application/vnd.ms-excel application/vnd.ms-powerpoint
    application/vnd.openxmlformats-officedocument.wordprocessingml.document
    application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
    application/vnd.openxmlformats-officedocument.presentationml.presentation
    video/webm
  ].freeze
  ALLOWED_FILE_PREFIXES = %w[image/ audio/].freeze
  BLOCKED_FILE_TYPES = %w[image/svg+xml].freeze # SVG can carry scripts

  ALLOWED_TAGS = %w[b strong i em u s strike del h1 h2 h3 p br div span ul ol li a blockquote code pre].freeze
  ALLOWED_ATTRIBUTES = %w[href].freeze

  scope :active, -> { where(status: 'active') }
  scope :archived, -> { where(status: 'archived') }
  scope :notdel, -> { where(stage: 'notdel') }
  scope :del, -> { where(stage: 'del') }
  scope :pinned, -> { where(pin: true) }
  scope :unpinned, -> { where(pin: false) }
  scope :with_reminder, -> { where.not(reminder: nil) }
  scope :pending_reminder, -> { with_reminder.where(reminder_done: false) }

  before_validation :normalize_fields
  before_save :refresh_search_text

  validates :title, length: { maximum: 200 }
  validates :content, length: { maximum: 100_000 }
  validates :color, inclusion: { in: COLORS + LEGACY_COLORS, message: 'is not a supported colour' }
  validates :kind, inclusion: { in: KINDS }
  validate :checklist_is_valid
  validate :tags_are_valid
  validate :reminder_is_in_future, if: :reminder_changed?

  def self.file_error(upload)
    return 'The selected file is empty.' if upload.size.to_i.zero?
    return "#{upload.original_filename} is larger than #{MAX_FILE_SIZE / 1.megabyte} MB." if upload.size > MAX_FILE_SIZE
    type = upload.content_type.to_s.split(';').first.to_s
    allowed = !BLOCKED_FILE_TYPES.include?(type) &&
              (ALLOWED_FILE_TYPES.include?(type) || ALLOWED_FILE_PREFIXES.any? { |p| type.start_with?(p) })
    allowed ? nil : "#{upload.original_filename} has an unsupported file type."
  end

  def trashed?
    stage == 'del'
  end

  def archived?
    status == 'archived'
  end

  def trash!
    update!(stage: 'del', trashed_at: Time.current)
  end

  def restore!
    update!(stage: 'notdel', trashed_at: nil, deleted_at: nil)
  end

  def archive!
    update!(status: 'archived', pin: false)
  end

  def unarchive!
    update!(status: 'active')
  end

  def pin!
    update!(pin: true, status: 'active')
  end

  def unpin!
    update!(pin: false)
  end

  def duplicate!
    copy = dup
    copy.assign_attributes(pin: false, reminder: nil, reminder_done: false, stage: 'notdel',
                           trashed_at: nil, deleted_at: nil, unique_id: nil)
    copy.title = "#{title} (copy)" if title.present?
    copy.labels = labels
    copy.save!
    files.each do |attachment|
      copy.files.attach(io: StringIO.new(attachment.download),
                        filename: attachment.filename.to_s, content_type: attachment.content_type)
    end
    copy
  end

  # Legacy notes hold plain text; notes saved by the new editor hold sanitized HTML.
  def content_html
    return '' if content.blank?
    return sanitize_html(content) if content =~ /<[a-z!\/]/i
    ERB::Util.html_escape(content).gsub(/\r?\n/, '<br>')
  end

  def formatted_date
    updated_at.strftime('%d-%b-%y')
  end

  def formatted_time
    updated_at.localtime.strftime('%H:%M:%S')
  end

  def attachment_list
    list = []
    if image.attached?
      list << attachment_json('image', image.blob, true)
    end
    files.attachments.each { |a| list << attachment_json(a.id.to_s, a.blob, false) }
    list
  end

  def as_api_json
    {
      id: id,
      title: title.to_s,
      content: content_html,
      kind: kind,
      checklist: checklist,
      color: color,
      pinned: pin,
      archived: archived?,
      trashed: trashed?,
      reminder: reminder && reminder.iso8601,
      reminder_done: reminder_done,
      tags: tags,
      labels: labels.map { |l| { id: l.id, name: l.label_name } },
      attachments: attachment_list,
      created_at: created_at.iso8601,
      updated_at: updated_at.iso8601,
      trashed_at: trashed_at && trashed_at.iso8601
    }
  end

  private

  def sanitize_html(html)
    ActionController::Base.helpers.sanitize(html, tags: ALLOWED_TAGS, attributes: ALLOWED_ATTRIBUTES)
  end

  def attachment_json(attachment_id, blob, legacy)
    helpers = Rails.application.routes.url_helpers
    type = blob.content_type.to_s
    kind = if type.start_with?('image/') then 'image'
           elsif type.start_with?('audio/') || blob.filename.to_s.start_with?('voice-note') then 'audio'
           else 'file'
           end
    {
      id: attachment_id,
      filename: blob.filename.to_s,
      content_type: type,
      byte_size: blob.byte_size,
      kind: kind,
      legacy: legacy,
      url: helpers.rails_blob_path(blob, only_path: true, disposition: 'inline'),
      download_url: helpers.rails_blob_path(blob, only_path: true, disposition: 'attachment')
    }
  end

  def normalize_fields
    self.title = title.to_s.strip.presence
    self.content = sanitize_html(content) if content.present?
    self.kind = 'text' if kind.blank?
    self.color = 'White' if color.blank?
    self.tags = Array(tags).map { |t| t.to_s.strip.sub(/\A#/, '') }.reject(&:blank?).uniq { |t| t.downcase }
    self.checklist = Array(checklist).map do |item|
      item = item.to_h.with_indifferent_access
      { 'id' => item[:id].presence || SecureRandom.hex(6), 'text' => item[:text].to_s,
        'done' => ActiveModel::Type::Boolean.new.cast(item[:done]) || false }
    end
    self.reminder_done = false if reminder_changed? && !reminder_done_changed?
    self.reminder_done = false if reminder.nil?
  end

  def refresh_search_text
    text = content.to_s.gsub(%r{</?(br|p|div|li|h\d|ul|ol|blockquote)[^>]*>}i, ' ')
    text = CGI.unescapeHTML(ActionController::Base.helpers.strip_tags(text))
    items = checklist.map { |i| i['text'] }
    self.search_text = [text, items, tags].flatten.join(' ').squish
  end

  def checklist_is_valid
    if checklist.size > 200
      errors.add(:checklist, 'can have at most 200 items')
    elsif checklist.any? { |i| i['text'].length > 500 }
      errors.add(:checklist, 'items can be at most 500 characters')
    end
  end

  def tags_are_valid
    if tags.size > 20
      errors.add(:tags, 'are limited to 20 per note')
    elsif tags.any? { |t| t.length > 30 }
      errors.add(:tags, 'can be at most 30 characters each')
    end
  end

  def reminder_is_in_future
    errors.add(:reminder, 'must be in the future') if reminder.present? && reminder <= Time.current
  end
end
