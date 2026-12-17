require 'test_helper'

class NotesControllerTest < ActionDispatch::IntegrationTest
  def post_note(attrs = {})
    post notes_path(format: :json), params: { note: attrs }, as: :json
  end

  def patch_note(note, attrs)
    patch note_path(note, format: :json), params: { note: attrs }, as: :json
  end

  def titles
    json['notes'].map { |n| n['title'] }
  end

  # ---- app shell ----
  test 'html routes render the app shell' do
    [root_path, '/notes/archived', '/notes/bin', '/notes/reminders', '/notes/dashboard'].each do |path|
      get path
      assert_response :success, path
      assert_select '#app'
    end
    label = Label.create!(label_name: 'Home')
    get label_path(label)
    assert_response :success
    assert_select '#app[data-label-id=?]', label.id.to_s
  end

  test 'old links still work' do
    note = make_note
    get new_note_path
    assert_redirected_to root_path(compose: 1)
    get edit_note_path(note)
    assert_redirected_to root_path(note: note.id)
    put archive_note_path(note)
    assert_redirected_to notes_path
    assert note.reload.archived?
    put notarchive_note_path(note)
    assert_not note.reload.archived?
  end

  # ---- create / update ----
  test 'create returns the saved note' do
    post_note(title: 'Hello', content: '<p>World</p>', color: 'Blue', tags: ['x'])
    assert_response :created
    n = json['note']
    assert_equal 'Hello', n['title']
    assert_equal 'Blue', n['color']
    assert_equal ['x'], n['tags']
    assert_equal 1, Note.count
  end

  test 'create rejects bad input with readable messages' do
    post_note(title: 'x', color: 'Nope')
    assert_response :unprocessable_entity
    assert_includes json['errors'].join, 'Color is not a supported colour'
    post_note(reminder: 1.day.ago.iso8601)
    assert_response :unprocessable_entity
    assert_includes json['errors'].join, 'Reminder must be in the future'
    assert_equal 0, Note.count
  end

  test 'missing params give a 400' do
    post notes_path(format: :json), params: {}, as: :json
    assert_response :bad_request
  end

  test 'update autosaves fields, checklist and labels' do
    note = make_note
    label = Label.create!(label_name: 'Work')
    patch_note(note, title: 'New', kind: 'list', content: '', color: 'Teal', pin: true,
                     checklist: [{ id: 'a', text: 'One', done: false }, { id: 'b', text: 'Two', done: true }],
                     tags: %w[a b], label_ids: [label.id, 99_999])
    assert_response :success
    n = json['note']
    assert_equal 'list', n['kind']
    assert_equal true, n['pinned']
    assert_equal %w[One Two], n['checklist'].map { |i| i['text'] }
    assert_equal true, n['checklist'].last['done']
    assert_equal [label.id], n['labels'].map { |l| l['id'] }
    assert_equal %w[a b], n['tags']
  end

  test 'update can clear labels and reminder' do
    label = Label.create!(label_name: 'Work')
    note = make_note(reminder: 1.day.from_now)
    note.labels << label
    patch_note(note, label_ids: [], reminder: nil)
    assert_response :success
    assert_equal [], json['note']['labels']
    assert_nil json['note']['reminder']
  end

  test 'update of unknown note is a 404 with a message' do
    patch note_path(0, format: :json), params: { note: { title: 'x' } }, as: :json
    assert_response :not_found
    assert json['errors'].first
  end

  test 'saved html is sanitized in the response' do
    post_note(content: '<p>ok</p><script>alert(1)</script>')
    assert_no_match(/script/, json['note']['content'])
  end

  # ---- listing ----
  test 'views separate active, archived, trashed and reminder notes' do
    make_note(title: 'active')
    make_note(title: 'archived').archive!
    make_note(title: 'trashed').trash!
    make_note(title: 'remind', reminder: 1.day.from_now)

    get notes_path(format: :json)
    assert_equal %w[active remind], titles.sort
    get notes_path(format: :json, view: 'archived')
    assert_equal ['archived'], titles
    get notes_path(format: :json, view: 'trash')
    assert_equal ['trashed'], titles
    get notes_path(format: :json, view: 'reminders')
    assert_equal ['remind'], titles
  end

  test 'search matches title, body, checklist, tags and labels, and is case-insensitive' do
    label = Label.create!(label_name: 'Holiday')
    make_note(title: 'Alpha', content: '<p>plain</p>')
    make_note(title: 'Beta', content: '<p>Contains Needle text</p>')
    make_note(title: 'Gamma', kind: 'list', checklist: [{ 'text' => 'buy needle' }])
    make_note(title: 'Delta', tags: ['needle'])
    make_note(title: 'Epsilon').labels << label

    get notes_path(format: :json, q: 'NEEDLE')
    assert_equal %w[Beta Delta Gamma], titles.sort
    get notes_path(format: :json, q: 'holiday')
    assert_equal ['Epsilon'], titles
    get notes_path(format: :json, q: 'alpha plain')
    assert_equal ['Alpha'], titles
    get notes_path(format: :json, q: '100%')
    assert_equal [], titles
  end

  test 'search does not match html tags' do
    make_note(title: 'A', content: '<div>hello</div>')
    get notes_path(format: :json, q: 'div')
    assert_equal [], titles
  end

  test 'filters by colour, pinned, tag, label and date' do
    label = Label.create!(label_name: 'L')
    make_note(title: 'red', color: 'Red', tags: ['t1']).labels << label
    make_note(title: 'pinned', pin: true)
    make_note(title: 'old').update_column(:updated_at, 10.days.ago)

    get notes_path(format: :json, color: 'Red')
    assert_equal ['red'], titles
    get notes_path(format: :json, pinned: '1')
    assert_equal ['pinned'], titles
    get notes_path(format: :json, tag: 't1')
    assert_equal ['red'], titles
    get notes_path(format: :json, label_id: label.id)
    assert_equal ['red'], titles
    get notes_path(format: :json, to: 5.days.ago.iso8601)
    assert_equal ['old'], titles
    get notes_path(format: :json, from: 5.days.ago.iso8601)
    assert_equal %w[pinned red], titles.sort
  end

  test 'sorting, with pinned notes first' do
    make_note(title: 'b')
    make_note(title: 'C')
    make_note(title: 'a')
    make_note(title: 'z', pin: true)
    get notes_path(format: :json, sort: 'alpha')
    assert_equal %w[z a b C], titles
    get notes_path(format: :json, sort: 'oldest')
    assert_equal %w[z b C a], titles
  end

  test 'pagination' do
    5.times { |i| make_note(title: "n#{i}") }
    get notes_path(format: :json, limit: 2)
    assert_equal 2, json['notes'].size
    assert_equal 5, json['total']
    assert json['has_more']
    get notes_path(format: :json, limit: 2, offset: 4)
    assert_equal 1, json['notes'].size
    assert_not json['has_more']
  end

  test 'invalid date filters do not crash' do
    make_note
    get notes_path(format: :json, from: 'garbage')
    assert_response :success
  end

  # ---- transitions ----
  test 'archive, pin and unpin' do
    note = make_note
    put archive_note_path(note, format: :json)
    assert json['note']['archived']
    put pinned_note_path(note, format: :json)
    assert json['note']['pinned']
    assert_not json['note']['archived']
    put unpinned_note_path(note, format: :json)
    assert_not json['note']['pinned']
  end

  test 'trash then restore' do
    note = make_note
    patch soft_delete_note_path(note, format: :json)
    assert json['note']['trashed']
    put restore_note_path(note, format: :json)
    assert_not json['note']['trashed']
  end

  test 'permanent delete needs the trash first' do
    note = make_note
    delete note_path(note, format: :json)
    assert_response :unprocessable_entity
    assert Note.exists?(note.id)
    note.trash!
    delete note_path(note, format: :json)
    assert_response :no_content
    assert_not Note.unscoped.exists?(note.id)
  end

  test 'empty trash only removes trashed notes' do
    keep = make_note
    2.times { make_note.trash! }
    delete empty_trash_notes_path(format: :json)
    assert_equal 2, json['deleted']
    assert_equal [keep.id], Note.unscoped.pluck(:id)
  end

  test 'copy creates a second note' do
    note = make_note(title: 'Orig')
    assert_difference 'Note.count', 1 do
      post copy_note_path(note, format: :json)
    end
    assert_response :created
    assert_equal 'Orig (copy)', json['note']['title']
  end

  test 'old set_reminder and add_label routes work' do
    note = make_note
    label = Label.create!(label_name: 'X')
    patch set_reminder_note_path(note, format: :json), params: { note: { reminder: 1.day.from_now.iso8601 } }, as: :json
    assert_response :success
    assert json['note']['reminder']
    patch add_label_note_path(note, format: :json), params: { note: { label_ids: [label.id] } }, as: :json
    assert_equal ['X'], json['note']['labels'].map { |l| l['name'] }
  end

  # ---- attachments ----
  def upload(name, type, body = 'hello')
    path = Rails.root.join('tmp', name)
    File.binwrite(path, body)
    Rack::Test::UploadedFile.new(path, type)
  end

  test 'attach and remove a file' do
    note = make_note
    post attachments_note_path(note), params: { files: [upload('a.txt', 'text/plain')] }
    assert_response :created
    att = json['note']['attachments']
    assert_equal 1, att.size
    assert_equal 'a.txt', att.first['filename']
    assert_equal 'file', att.first['kind']
    delete attachment_note_path(note, attachment_id: att.first['id'])
    assert_response :success
    assert_equal [], json['note']['attachments']
  end

  test 'an image is listed as an image attachment' do
    note = make_note
    png = Base64.decode64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
    post attachments_note_path(note), params: { files: [upload('p.png', 'image/png', png)] }
    assert_equal 'image', json['note']['attachments'].first['kind']
  end

  test 'unsupported files are rejected and not stored' do
    note = make_note
    post attachments_note_path(note), params: { files: [upload('x.svg', 'image/svg+xml', '<svg/>')] }
    assert_response :unprocessable_entity
    assert_equal 0, note.reload.files.count
  end

  test 'a file whose real type is not allowed is not kept' do
    note = make_note
    post attachments_note_path(note), params: { files: [upload('fake.pdf', 'application/pdf', "MZ\x90\x00binary".b)] }
    assert_response :unprocessable_entity
    assert_equal 0, note.reload.files.count
  end

  test 'attachment count is limited' do
    note = make_note
    10.times { |i| note.files.attach(io: StringIO.new('x'), filename: "f#{i}.txt", content_type: 'text/plain') }
    post attachments_note_path(note), params: { files: [upload('b.txt', 'text/plain')] }
    assert_response :unprocessable_entity
    assert_includes json['errors'].join, 'at most 10'
  end

  test 'attaching without a file is a bad request' do
    post attachments_note_path(make_note), params: {}
    assert_response :bad_request
  end

  # ---- stats ----
  test 'stats' do
    make_note(pin: true)
    make_note.archive!
    make_note.trash!
    make_note(reminder: 1.day.from_now)
    make_note(reminder: 1.day.from_now).update_column(:reminder, 1.hour.ago)
    make_note(tags: %w[b a])
    label = Label.create!(label_name: 'Empty')

    get stats_notes_path(format: :json)
    s = json
    assert_equal 4, s['total']
    assert_equal 1, s['pinned']
    assert_equal 2, s['reminders']
    assert_equal 1, s['overdue']
    assert_equal 1, s['archived']
    assert_equal 1, s['trash']
    assert_equal %w[a b], s['tags']
    assert_equal [{ 'id' => label.id, 'name' => 'Empty', 'count' => 0 }], s['labels']
    assert_equal 4, s['recent'].size
    assert_equal 2, s['upcoming'].size
  end
end
