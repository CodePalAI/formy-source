@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('messages.mail.email_verification_code.preheader', ['minutes' => $ttlMinutes]),
])
# {{ __('messages.mail.email_verification_code.headline') }}

{{ __('messages.mail.email_verification_code.greeting', ['name' => $name]) }}

{{ __('messages.mail.email_verification_code.intro') }}

{{-- The code is a value to be transcribed, not language: mono and forced LTR so
     the digits cannot be reordered by the surrounding RTL text, and tracked out
     so a reader can copy it a character at a time without losing their place. --}}
@component('mail::panel', ['variant' => 'code', 'dir' => 'ltr'])
{{ $code }}
@endcomponent

{{ __('messages.mail.email_verification_code.ttl', ['minutes' => $ttlMinutes]) }}

{{ __('messages.mail.email_verification_code.ignore') }}

{{ __('messages.mail.support.keep_code_private') }}

@endcomponent
