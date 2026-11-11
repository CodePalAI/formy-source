@use('App\Service\Email\MailMarkdown')
@component('mail::message', ['mailSupport' => $mailSupport ?? null])

{{ __('messages.mail.signer_identity_code.greeting') }}

{!! __('messages.mail.signer_identity_code.intro', ['title' => MailMarkdown::text($form->title)]) !!}

@component('mail::panel', ['dir' => 'ltr'])
# {{ $code }}
@endcomponent

{{ __('messages.mail.signer_identity_code.expiry', ['minutes' => $expiresMinutes]) }}

{{ __('messages.mail.signer_identity_code.ignore') }}

{{ __('messages.mail.support.keep_code_private') }}

@endcomponent
