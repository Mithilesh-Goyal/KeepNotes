ENV['RAILS_ENV'] ||= 'test'
require File.expand_path('../../config/environment', __FILE__)
require 'rails/test_help'

class ActiveSupport::TestCase

  # Add more helper methods to be used by all tests here...
end

class ActiveSupport::TestCase
  def make_note(attrs = {})
    Note.create!({ title: 'Sample', content: '<p>Body</p>' }.merge(attrs))
  end

  def json
    JSON.parse(response.body)
  end
end
