@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('fireberry.mail.connect_code.preheader', ['minutes' => $ttlMinutes]),
])
# {{ __('fireberry.mail.connect_code.headline') }}

{{-- No name here: the code can be requested for any address, and a name
     nobody has proven yet must never reach someone's inbox under Formy's brand. --}}
{{ __('fireberry.mail.connect_code.greeting_anonymous') }}

{{ __('fireberry.mail.connect_code.intro') }}

{{-- A value to transcribe, not language: mono, forced LTR, tracked out. --}}
@component('mail::panel', ['variant' => 'code', 'dir' => 'ltr'])
{{ $code }}
@endcomponent

{{ __('fireberry.mail.connect_code.ttl', ['minutes' => $ttlMinutes]) }}

{{ __('fireberry.mail.connect_code.ignore') }}

{{ __('messages.mail.support.keep_code_private') }}

@endcomponent
