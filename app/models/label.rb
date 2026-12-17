class Label < ApplicationRecord
  has_and_belongs_to_many :notes

  before_validation { self.label_name = label_name.to_s.squish }

  validates :label_name, presence: true, length: { maximum: 40 },
                         uniqueness: { case_sensitive: false, message: 'already exists' }

  def name_with_initial
    label_name.to_s
  end
end
