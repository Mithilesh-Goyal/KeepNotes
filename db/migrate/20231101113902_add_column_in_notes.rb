class AddColumnInNotes < ActiveRecord::Migration[5.2]
  def change
    add_column :notes, :status, :string, default: 'active', null: false unless column_exists?(:notes, :status)
    add_column :notes, :stage, :string, default: 'notdel', null: false unless column_exists?(:notes, :stage)
    add_column :notes, :pin, :boolean, default: 'false', null: false unless column_exists?(:notes, :pin)
    add_column :notes, :color, :string, default: 'White', null: false unless column_exists?(:notes, :color)
    add_column :notes, :deleted_at, :datetime unless column_exists?(:notes, :deleted_at)
  end
end
