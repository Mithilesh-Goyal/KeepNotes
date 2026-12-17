class ApplicationController < ActionController::Base
  protect_from_forgery with: :exception

  rescue_from ActiveRecord::RecordNotFound do
    respond_to do |format|
      format.json { render json: { errors: ['That item no longer exists.'] }, status: :not_found }
      format.any { redirect_to root_path, alert: 'That item no longer exists.' }
    end
  end

  rescue_from ActionController::ParameterMissing do |e|
    render json: { errors: ["Missing parameter: #{e.param}"] }, status: :bad_request
  end

  private

  def render_errors(record, status = :unprocessable_entity)
    render json: { errors: record.errors.full_messages }, status: status
  end
end
