require 'test_helper'

class LabelsControllerTest < ActionDispatch::IntegrationTest
  test 'create, list, rename and delete' do
    post labels_path(format: :json), params: { label: { label_name: 'Work' } }, as: :json
    assert_response :created
    id = json['label']['id']

    get labels_path(format: :json)
    assert_equal ['Work'], json['labels'].map { |l| l['name'] }

    put label_path(id, format: :json), params: { label: { label_name: 'Office' } }, as: :json
    assert_equal 'Office', json['label']['name']

    delete label_path(id, format: :json)
    assert_response :no_content
    assert_equal 0, Label.count
  end

  test 'duplicate and blank names give messages' do
    Label.create!(label_name: 'Work')
    post labels_path(format: :json), params: { label: { label_name: 'work' } }, as: :json
    assert_response :unprocessable_entity
    assert_includes json['errors'].join, 'already exists'
    post labels_path(format: :json), params: { label: { label_name: ' ' } }, as: :json
    assert_includes json['errors'].join, "can't be blank"
  end

  test 'deleting a label keeps its notes' do
    label = Label.create!(label_name: 'Temp')
    note = make_note
    note.labels << label
    delete label_path(label, format: :json)
    assert Note.exists?(note.id)
    assert_equal [], note.reload.labels.to_a
  end
end
