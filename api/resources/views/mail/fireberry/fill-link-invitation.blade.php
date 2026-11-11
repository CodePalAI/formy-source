@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => $preheader,
])
{{ $greeting }}

{{ $intro }}

@component('mail::button', ['url' => $url])
{{ $cta }}
@endcomponent

{{ $expiry }}

@endcomponent
