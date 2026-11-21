@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('messages.mail.bulk_fill_invitation.preheader', ['form' => $form->title]),
])

{!! __('messages.mail.bulk_fill_invitation.greeting', ['name' => MailMarkdown::text($recipient->name ?: __('messages.mail.bulk_fill_invitation.fallback_name'))]) !!}

@if(!empty($orderNumber) && !$isReminder)
{!! __('messages.mail.bulk_fill_invitation.intro_order', ['sender' => MailMarkdown::text($senderName ?: config('app.name')), 'form' => MailMarkdown::text($form->title), 'order' => MailMarkdown::text("\u{2066}".$orderNumber."\u{2069}")]) !!}
@else
{!! __($isReminder ? 'messages.mail.bulk_fill_invitation.intro_reminder' : 'messages.mail.bulk_fill_invitation.intro', ['sender' => MailMarkdown::text($senderName ?: config('app.name')), 'form' => MailMarkdown::text($form->title)]) !!}
@endif

@component('mail::button', ['url' => $fillUrl])
{{ __('messages.mail.bulk_fill_invitation.cta') }}
@endcomponent

{{ __('messages.mail.bulk_fill_invitation.personal_link') }}

{{ __('messages.mail.bulk_fill_invitation.not_you') }}

@if(!empty($senderEmail))
{{ __('messages.mail.support.form_sender') }}
@endif

@endcomponent
