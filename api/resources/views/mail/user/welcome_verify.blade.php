@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('verification.welcome_preheader', ['hours' => $linkTtlHours]),
])
# {{ __('verification.welcome_headline') }}

{{ __('verification.welcome_greeting', ['name' => $firstName]) }}

{{ __('verification.welcome_intro', ['app' => $appName]) }}

{{ __('verification.welcome_action_intro') }}

@component('mail::button', ['url' => $verificationUrl])
{{ __('verification.welcome_action') }}
@endcomponent

{{ __('verification.welcome_soft_gate') }}

{{ __('verification.email_expires', ['hours' => $linkTtlHours]) }}

{{ __('verification.welcome_outro', ['app' => $appName]) }}

{{ __('Regards,') }}<br>{{ $appName }}

{{-- The button is the primary path; this is the fallback for clients that
     strip it. The URL is a bare LTR token inside RTL Hebrew, so it goes in an
     ltr panel to stop BiDi reordering from mangling the query string. --}}
@slot('subcopy')
{{ __("If you're having trouble clicking the \":actionText\" button, copy and paste the URL below\ninto your web browser:", ['actionText' => __('verification.welcome_action')]) }}

@component('mail::panel', ['dir' => 'ltr'])
{{ $verificationUrl }}
@endcomponent
@endslot
@endcomponent
