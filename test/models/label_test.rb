require 'test_helper'

class LabelTest < ActiveSupport::TestCase
  test 'requires a name' do
    assert_not Label.new(label_name: '   ').valid?
  end

  test 'name is unique ignoring case and surrounding spaces' do
    Label.create!(label_name: 'Work')
    dup = Label.new(label_name: '  work ')
    assert_not dup.valid?
    assert_includes dup.errors.full_messages.join, 'already exists'
  end

  test 'name length is limited' do
    assert_not Label.new(label_name: 'a' * 41).valid?
  end
end
