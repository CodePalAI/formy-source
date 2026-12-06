@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('verification.welcome_preheader', ['hours' => $codeTtlHours ?? $linkTtlHours]),
])
# {{ __('verification.welcome_headline') }}

{{ __('verification.welcome_greeting', ['name' => $firstName]) }}

{{ __('verification.welcome_intro', ['app' => $appName]) }}

@if (! empty($code))
{{ __('verification.welcome_code_intro', ['app' => $appName]) }}

{{-- The code is a value to be transcribed, not language: mono and forced LTR so
     the digits cannot be reordered by the surrounding RTL text. --}}
@component('mail::panel', ['variant' => 'code', 'dir' => 'ltr'])
{{ $code }}
@endcomponent

{{ __('verification.welcome_code_ttl', ['hours' => $codeTtlHours, 'app' => $appName]) }}

{{ __('verification.welcome_link_intro') }}
@else
{{ __('verification.welcome_action_intro') }}
@endif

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
