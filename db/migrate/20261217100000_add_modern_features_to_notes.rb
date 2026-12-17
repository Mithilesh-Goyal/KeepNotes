class AddModernFeaturesToNotes < ActiveRecord::Migration[5.2]
  def up
    add_column :notes, :kind, :string, default: 'text', null: false
    add_column :notes, :checklist, :jsonb, default: [], null: false
    add_column :notes, :tags, :string, array: true, default: [], null: false
    add_column :notes, :reminder_done, :boolean, default: false, null: false
    add_column :notes, :trashed_at, :datetime
    add_column :notes, :search_text, :text

    add_index :notes, [:status, :stage]
    add_index :notes, :updated_at
    add_index :notes, :tags, using: :gin

    # Backfill the new columns for notes that already exist.
    execute <<-SQL
      UPDATE notes
      SET search_text = regexp_replace(coalesce(content, ''), '<[^>]*>', ' ', 'g'),
          trashed_at  = CASE WHEN stage = 'del' THEN updated_at END
    SQL
  end

  def down
    remove_index :notes, :tags
    remove_index :notes, :updated_at
    remove_index :notes, [:status, :stage]
    remove_column :notes, :search_text
    remove_column :notes, :trashed_at
    remove_column :notes, :reminder_done
    remove_column :notes, :tags
    remove_column :notes, :checklist
    remove_column :notes, :kind
  end
end
