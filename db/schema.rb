# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# Note that this schema.rb definition is the authoritative source for your
# database schema. If you need to create the application database on another
# system, you should be using db:schema:load, not running all the migrations
# from scratch. The latter is a flawed and unsustainable approach (the more migrations
# you'll amass, the slower it'll run and the greater likelihood for issues).
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema.define(version: 2026_12_17_100000) do

  # These are extensions that must be enabled in order to support this database
  enable_extension "plpgsql"

  create_table "active_storage_attachments", force: :cascade do |t|
    t.string "name", null: false
    t.string "record_type", null: false
    t.bigint "record_id", null: false
    t.bigint "blob_id", null: false
    t.datetime "created_at", null: false
    t.index ["blob_id"], name: "index_active_storage_attachments_on_blob_id"
    t.index ["record_type", "record_id", "name", "blob_id"], name: "index_active_storage_attachments_uniqueness", unique: true
  end

  create_table "active_storage_blobs", force: :cascade do |t|
    t.string "key", null: false
    t.string "filename", null: false
    t.string "content_type"
    t.text "metadata"
    t.bigint "byte_size", null: false
    t.string "checksum", null: false
    t.datetime "created_at", null: false
    t.index ["key"], name: "index_active_storage_blobs_on_key", unique: true
  end

  create_table "addbackground_image_to_notes", force: :cascade do |t|
    t.string "background_image"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
  end

  create_table "background_images", force: :cascade do |t|
    t.bigint "note_id"
    t.string "image"
    t.index ["note_id"], name: "index_background_images_on_note_id"
  end

  create_table "labels", id: :serial, force: :cascade do |t|
    t.string "label_name"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
  end

  create_table "labels_notes", id: false, force: :cascade do |t|
    t.integer "label_id"
    t.integer "note_id"
    t.index ["label_id"], name: "index_labels_notes_on_label_id"
    t.index ["note_id"], name: "index_labels_notes_on_note_id"
  end

  create_table "my_notes", force: :cascade do |t|
    t.string "title"
    t.datetime "deleted_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
  end

  create_table "notes", id: :serial, force: :cascade do |t|
    t.string "title"
    t.text "content"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "status", default: "active", null: false
    t.string "stage", default: "notdel", null: false
    t.boolean "pin", default: false, null: false
    t.string "color", default: "White", null: false
    t.datetime "deleted_at"
    t.string "unique_id"
    t.datetime "reminder"
    t.string "background_image"
    t.string "kind", default: "text", null: false
    t.jsonb "checklist", default: [], null: false
    t.string "tags", default: [], null: false, array: true
    t.boolean "reminder_done", default: false, null: false
    t.datetime "trashed_at"
    t.text "search_text"
    t.index ["status", "stage"], name: "index_notes_on_status_and_stage"
    t.index ["tags"], name: "index_notes_on_tags", using: :gin
    t.index ["updated_at"], name: "index_notes_on_updated_at"
  end

  add_foreign_key "active_storage_attachments", "active_storage_blobs", column: "blob_id"
  add_foreign_key "background_images", "notes"
end
