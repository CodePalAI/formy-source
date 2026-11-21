@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('messages.save_for_later.mail.preheader', ['date' => $expiresOn]),
])
# {{ __('messages.save_for_later.mail.heading') }}

{!! __('messages.save_for_later.mail.intro', ['form' => MailMarkdown::text($formTitle)]) !!}

@component('mail::button', ['url' => $resumeUrl])
{{ __('messages.save_for_later.mail.cta') }}
@endcomponent

{!! __('messages.save_for_later.mail.expiry', ['date' => MailMarkdown::text($expiresOn)]) !!}

@if($hasSignature)
{{ __('messages.save_for_later.mail.signature_note') }}
@endif

@if($hasFiles)
{{ __('messages.save_for_later.mail.files_note') }}
@endif

{{ __('messages.save_for_later.mail.personal_link') }}

{{-- The button is the way in; this is for mail clients that strip it. The
     URL is a bare LTR token inside RTL text, so it sits in an ltr panel. A
     mail nobody asked for is a footnote, not part of the message. --}}
@slot('subcopy')
{{ __('messages.save_for_later.mail.not_you') }}

{{ __('messages.save_for_later.mail.button_fallback') }}

@component('mail::panel', ['dir' => 'ltr'])
{{ $resumeUrl }}
@endcomponent
@endslot
@endcomponent
