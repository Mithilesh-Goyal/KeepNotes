class LabelsController < ApplicationController
  before_action :set_label, only: [:update, :destroy]

  def index
    respond_to do |format|
      format.html { redirect_to root_path }
      format.json { render json: { labels: Label.order(Arel.sql('LOWER(label_name)')).map { |l| label_json(l) } } }
    end
  end

  # Opens the app on the notes of a label.
  def show
    @initial_view = 'notes'
    @label_id = params[:id]
    render 'notes/index', formats: [:html]
  end

  def create
    label = Label.new(label_params)
    if label.save
      render json: { label: label_json(label) }, status: :created
    else
      render_errors(label)
    end
  end

  def update
    if @label.update(label_params)
      render json: { label: label_json(@label) }
    else
      render_errors(@label)
    end
  end

  # Removes the label only; its notes are kept.
  def destroy
    @label.destroy
    head :no_content
  end

  private

  def set_label
    @label = Label.find(params[:id])
  end

  def label_json(label)
    { id: label.id, name: label.label_name }
  end

  def label_params
    params.require(:label).permit(:label_name)
  end
end
