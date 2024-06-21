class NotemailerMailer < ApplicationMailer
  def send_note(user, note)
    @user = user
    @note = note
    mail(to: @user.email, subject: 'New Note Created')
  end
end
