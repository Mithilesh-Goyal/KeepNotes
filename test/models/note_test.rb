require 'test_helper'

class NoteTest < ActiveSupport::TestCase
  test 'defaults' do
    note = Note.create!
    assert_equal 'text', note.kind
    assert_equal 'White', note.color
    assert_equal [], note.checklist
    assert_equal [], note.tags
    assert_equal false, note.pin
    assert_equal 'active', note.status
    assert_equal 'notdel', note.stage
  end

  test 'content is sanitized' do
    note = make_note(content: '<p onclick="x()">Hi</p><script>alert(1)</script><b>bold</b>')
    assert_no_match(/script|onclick/, note.content)
    assert_includes note.content, '<b>bold</b>'
  end

  test 'dangerous links and handlers are stripped' do
    note = make_note(content: '<a href="javascript:alert(1)" onclick="x()">x</a><img src=x onerror=alert(1)><iframe src="//evil"></iframe>')
    assert_no_match(/javascript:|onclick|onerror|iframe|<img/i, note.content)
    safe = make_note(content: '<a href="https://example.com">ok</a>')
    assert_includes safe.content, 'href="https://example.com"'
  end

  test 'legacy plain text content is escaped and keeps line breaks' do
    note = make_note(content: nil)
    note.update_column(:content, "a < b\nsecond line")
    assert_equal 'a &lt; b<br>second line', note.reload.content_html
  end

  test 'rejects unknown colours but accepts legacy ones' do
    assert_not Note.new(color: 'Hotpink').valid?
    assert Note.new(color: 'Blue Bell').valid?
    assert Note.new(color: 'Pista-Green').valid?
  end

  test 'title and content limits' do
    assert_not Note.new(title: 'a' * 201).valid?
    assert_not Note.new(content: 'a' * 100_001).valid?
  end

  test 'checklist is normalised' do
    note = make_note(kind: 'list', checklist: [{ 'text' => 'Milk', 'done' => 'true' }, { 'id' => 'abc', 'text' => 'Eggs' }])
    assert_equal ['Milk', 'Eggs'], note.checklist.map { |i| i['text'] }
    assert_equal [true, false], note.checklist.map { |i| i['done'] }
    assert note.checklist.all? { |i| i['id'].present? }
    assert_equal 'abc', note.checklist.last['id']
  end

  test 'checklist limits' do
    too_many = Array.new(201) { { 'text' => 'x' } }
    assert_not Note.new(checklist: too_many).valid?
    assert_not Note.new(checklist: [{ 'text' => 'x' * 501 }]).valid?
  end

  test 'tags are cleaned, de-duplicated and limited' do
    note = make_note(tags: ['#Ruby', 'ruby', ' rails ', ''])
    assert_equal %w[Ruby rails], note.tags
    assert_not Note.new(tags: Array.new(21) { |i| "t#{i}" }).valid?
    assert_not Note.new(tags: ['a' * 31]).valid?
  end

  test 'reminder must be in the future when set' do
    note = Note.new(reminder: 1.hour.ago)
    assert_not note.valid?
    assert_includes note.errors.full_messages.join, 'Reminder must be in the future'
    assert Note.new(reminder: 1.hour.from_now).valid?
  end

  test 'an existing past reminder does not block other edits' do
    note = make_note(reminder: 1.hour.from_now)
    note.update_column(:reminder, 1.hour.ago)
    assert note.reload.update(title: 'Renamed')
  end

  test 'changing the reminder clears the done flag' do
    note = make_note(reminder: 1.hour.from_now)
    note.update!(reminder_done: true)
    note.update!(reminder: 2.hours.from_now)
    assert_not note.reminder_done
  end

  test 'search text covers body, checklist and tags' do
    note = make_note(title: 'T', content: '<p>Hello <b>world</b></p>', kind: 'list', checklist: [{ 'text' => 'Buy tea' }], tags: ['home'])
    assert_equal 'Hello world Buy tea home', note.search_text
  end

  test 'state transitions' do
    note = make_note(pin: true)
    note.archive!
    assert note.archived?
    assert_not note.pin, 'archiving unpins'
    note.pin!
    assert_not note.archived?, 'pinning unarchives'
    note.trash!
    assert note.trashed?
    assert note.trashed_at
    note.restore!
    assert_not note.trashed?
    assert_nil note.trashed_at
  end

  test 'duplicate copies content and labels but not pin or reminder' do
    label = Label.create!(label_name: 'Work')
    note = make_note(title: 'Plan', pin: true, reminder: 1.day.from_now, tags: ['a'])
    note.labels << label
    copy = note.duplicate!
    assert_not_equal note.id, copy.id
    assert_equal 'Plan (copy)', copy.title
    assert_equal note.content, copy.content
    assert_equal [label], copy.labels.to_a
    assert_not copy.pin
    assert_nil copy.reminder
    assert_equal ['a'], copy.tags
  end

  test 'file validation' do
    upload = Struct.new(:size, :content_type, :original_filename)
    assert_nil Note.file_error(upload.new(100, 'image/png', 'a.png'))
    assert_nil Note.file_error(upload.new(100, 'application/pdf', 'a.pdf'))
    assert_nil Note.file_error(upload.new(100, 'audio/webm;codecs=opus', 'v.webm'))
    assert_match(/larger than 10 MB/, Note.file_error(upload.new(11.megabytes, 'image/png', 'big.png')))
    assert_match(/unsupported/, Note.file_error(upload.new(100, 'image/svg+xml', 'x.svg')))
    assert_match(/unsupported/, Note.file_error(upload.new(100, 'application/x-msdownload', 'x.exe')))
    assert_match(/empty/, Note.file_error(upload.new(0, 'image/png', 'e.png')))
  end
end
