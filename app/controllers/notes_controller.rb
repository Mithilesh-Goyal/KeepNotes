class NotesController < ApplicationController
  PER_PAGE = 60
  SORTS = {
    'updated' => 'notes.updated_at DESC',
    'created' => 'notes.created_at DESC',
    'oldest'  => 'notes.created_at ASC',
    'alpha'   => 'LOWER(notes.title) ASC NULLS LAST, notes.updated_at DESC'
  }.freeze

  before_action :set_note, only: [:show, :update, :destroy, :archive, :notarchive, :soft_delete, :restore,
                                  :pinned, :unpinned, :add_label, :copy, :set_reminder, :delete_image,
                                  :add_attachments, :remove_attachment]

  # HTML routes only render the app shell; the data comes from the JSON endpoints below.
  def index
    respond_to do |format|
      format.html { render_shell('notes') }
      format.json { render json: notes_payload }
    end
  end

  def archived;  render_shell('archived'); end
  def bin;       render_shell('trash'); end
  def reminders; render_shell('reminders'); end
  def dashboard; render_shell('dashboard'); end
  def show_label; render_shell('notes'); end

  def new
    redirect_to root_path(compose: 1)
  end

  def edit
    redirect_to root_path(note: params[:id])
  end

  def show
    respond_to do |format|
      format.json { render json: { note: @note.as_api_json } }
      format.html { redirect_to root_path(note: @note.id) }
    end
  end

  def create
    note = Note.new(note_params)
    note.label_ids = label_ids_param if params[:note].key?(:label_ids)
    if note.save
      respond_with_note(note, status: :created, redirect: notes_path, notice: 'Note created.')
    else
      respond_with_errors(note)
    end
  end

  def update
    @note.assign_attributes(note_params)
    @note.label_ids = label_ids_param if params[:note].key?(:label_ids)
    if @note.save
      respond_with_note(@note, redirect: notes_path)
    else
      respond_with_errors(@note)
    end
  end

  # Permanent deletion; a note has to be in the trash first.
  def destroy
    unless @note.trashed?
      return respond_to do |format|
        format.json { render json: { errors: ['Move the note to the trash before deleting it permanently.'] }, status: :unprocessable_entity }
        format.html { redirect_to notes_path, alert: 'Move the note to the trash first.' }
      end
    end
    @note.really_destroy!
    respond_to do |format|
      format.json { head :no_content }
      format.html { redirect_to notes_bin_path, notice: 'Note deleted permanently.' }
    end
  end

  def empty_trash
    count = 0
    Note.del.find_each { |note| note.really_destroy!; count += 1 }
    respond_to do |format|
      format.json { render json: { deleted: count } }
      format.html { redirect_to notes_bin_path, notice: 'Trash emptied.' }
    end
  end

  def archive;    transition { @note.archive! }; end
  def notarchive; transition { @note.unarchive! }; end
  def soft_delete; transition { @note.trash! }; end
  def restore;    transition { @note.restore! }; end
  def pinned;     transition { @note.pin! }; end
  def unpinned;   transition { @note.unpin! }; end

  def copy
    copy = @note.duplicate!
    respond_with_note(copy, status: :created, redirect: notes_path, notice: 'Note was successfully copied.')
  rescue ActiveRecord::RecordInvalid => e
    respond_with_errors(e.record)
  end
  alias_method :create_copy, :copy
  alias_method :copy_note, :copy

  def add_label
    @note.label_ids = label_ids_param
    respond_with_note(@note, redirect: notes_path)
  end

  def set_reminder
    @note.assign_attributes(params.require(:note).permit(:reminder, :reminder_done))
    if @note.save
      respond_with_note(@note, redirect: notes_path, notice: 'Reminder set successfully!')
    else
      respond_with_errors(@note)
    end
  end

  def add_attachments
    uploads = Array(params[:files]).select { |f| f.respond_to?(:original_filename) }
    return render(json: { errors: ['Choose at least one file to attach.'] }, status: :bad_request) if uploads.empty?

    existing = @note.files.attachments.size + (@note.image.attached? ? 1 : 0)
    if existing + uploads.size > Note::MAX_FILES
      return render json: { errors: ["A note can have at most #{Note::MAX_FILES} attachments."] }, status: :unprocessable_entity
    end
    error = uploads.map { |u| Note.file_error(u) }.compact.first
    return render(json: { errors: [error] }, status: :unprocessable_entity) if error

    uploads.each { |u| @note.files.attach(u) }
    # Active Storage detects the real type from the bytes; drop anything that isn't allowed.
    @note.files.attachments.reload.each do |attachment|
      type = attachment.blob.content_type.to_s
      next if Note::ALLOWED_FILE_TYPES.include?(type) ||
              (Note::ALLOWED_FILE_PREFIXES.any? { |p| type.start_with?(p) } && !Note::BLOCKED_FILE_TYPES.include?(type))
      attachment.purge
      return render json: { errors: ["#{attachment.blob.filename} has an unsupported file type."] }, status: :unprocessable_entity
    end
    @note.touch
    render json: { note: @note.reload.as_api_json }, status: :created
  end

  def remove_attachment
    if params[:attachment_id] == 'image'
      @note.image.purge
    else
      @note.files.attachments.find(params[:attachment_id]).purge
    end
    @note.touch
    render json: { note: @note.reload.as_api_json }
  end

  def delete_image
    @note.image.purge
    respond_to do |format|
      format.json { render json: { note: @note.reload.as_api_json } }
      format.html { redirect_to notes_path, notice: 'Image deleted successfully.' }
    end
  end

  def stats
    live = Note.notdel
    recent = live.active.order(updated_at: :desc, id: :desc).limit(6)
    upcoming = live.pending_reminder.order(:reminder).limit(30)
    render json: {
      total: live.active.count,
      pinned: live.active.pinned.count,
      reminders: live.pending_reminder.count,
      overdue: live.pending_reminder.where('reminder <= ?', Time.current).count,
      archived: live.archived.count,
      trash: Note.del.count,
      labels: label_counts,
      tags: tag_list,
      recent: recent.includes(:labels).map(&:as_api_json),
      upcoming: upcoming.includes(:labels).map(&:as_api_json),
      server_time: Time.current.iso8601
    }
  end

  private

  def set_note
    @note = Note.find(params[:id])
  end

  def render_shell(view)
    @initial_view = view
    @label_id = params[:id].presence
    @open_note = params[:note].presence
    @compose = params[:compose].present?
    render 'notes/index', formats: [:html]
  end

  # Runs a state change and answers JSON for the app or a redirect for old-style links.
  def transition
    yield
    respond_with_note(@note, redirect: request.referer || notes_path)
  rescue ActiveRecord::RecordInvalid => e
    respond_with_errors(e.record)
  end

  def respond_with_note(note, status: :ok, redirect: notes_path, notice: nil)
    respond_to do |format|
      format.json { render json: { note: note.as_api_json }, status: status }
      format.html { redirect_to redirect, notice: notice }
    end
  end

  def respond_with_errors(note)
    respond_to do |format|
      format.json { render_errors(note) }
      format.html { redirect_back fallback_location: notes_path, alert: note.errors.full_messages.to_sentence }
    end
  end

  def note_params
    params.require(:note).permit(:title, :content, :color, :kind, :pin, :status, :reminder, :reminder_done,
                                 :image, :unique_id, tags: [], checklist: [:id, :text, :done])
  end

  def label_ids_param
    ids = Array(params[:note] && params[:note][:label_ids]).map(&:to_i)
    Label.where(id: ids).pluck(:id)
  end

  def notes_payload
    scope = Note.includes(:labels).with_attached_files.with_attached_image
    view = params[:view].to_s
    scope = case view
            when 'archived'  then scope.archived.notdel
            when 'trash'     then scope.del
            when 'reminders' then scope.notdel.with_reminder
            else scope.active.notdel
            end

    scope = apply_filters(scope)
    total = scope.count
    limit = [[params[:limit].to_i, 1].max, 100].min if params[:limit].present?
    limit ||= PER_PAGE
    offset = [params[:offset].to_i, 0].max
    notes = scope.order(Arel.sql(order_clause(view))).limit(limit).offset(offset)

    { notes: notes.map(&:as_api_json), total: total, has_more: offset + limit < total }
  end

  def order_clause(view)
    return 'notes.reminder_done ASC, notes.reminder ASC, notes.id DESC' if view == 'reminders' && params[:sort] == 'reminder'
    return 'COALESCE(notes.trashed_at, notes.updated_at) DESC, notes.id DESC' if view == 'trash'
    sort = SORTS.fetch(params[:sort].to_s, SORTS['updated'])
    pin_first = %w[archived trash reminders].include?(view) ? '' : 'notes.pin DESC, '
    "#{pin_first}#{sort}, notes.id DESC"
  end

  def apply_filters(scope)
    if params[:q].present?
      params[:q].to_s.split.first(8).each do |term|
        like = "%#{Note.sanitize_sql_like(term)}%"
        scope = scope.where(
          'notes.title ILIKE :q OR notes.search_text ILIKE :q OR notes.id IN ' \
          '(SELECT ln.note_id FROM labels_notes ln JOIN labels l ON l.id = ln.label_id WHERE l.label_name ILIKE :q)', q: like
        )
      end
    end
    scope = scope.where('notes.id IN (SELECT note_id FROM labels_notes WHERE label_id = ?)', params[:label_id].to_i) if params[:label_id].present?
    scope = scope.where(color: params[:color]) if params[:color].present?
    scope = scope.where(pin: true) if params[:pinned] == '1'
    scope = scope.where('? = ANY (notes.tags)', params[:tag].to_s.sub(/\A#/, '')) if params[:tag].present?
    scope = scope.where('notes.updated_at >= ?', parse_time(params[:from])) if params[:from].present?
    scope = scope.where('notes.updated_at <= ?', parse_time(params[:to])) if params[:to].present?
    scope
  end

  def parse_time(value)
    Time.zone.parse(value.to_s) || Time.zone.at(0)
  rescue ArgumentError
    Time.zone.at(0)
  end

  def label_counts
    sql = <<-SQL
      SELECT l.id, l.label_name, COUNT(n.id) AS cnt
      FROM labels l
      LEFT JOIN labels_notes ln ON ln.label_id = l.id
      LEFT JOIN notes n ON n.id = ln.note_id AND n.deleted_at IS NULL AND n.stage = 'notdel'
      GROUP BY l.id, l.label_name ORDER BY LOWER(l.label_name)
    SQL
    ActiveRecord::Base.connection.select_all(sql).map { |r| { id: r['id'].to_i, name: r['label_name'], count: r['cnt'].to_i } }
  end

  def tag_list
    ActiveRecord::Base.connection.select_values(
      "SELECT DISTINCT unnest(tags) AS t FROM notes WHERE deleted_at IS NULL AND stage = 'notdel' ORDER BY t LIMIT 100"
    )
  end
end
