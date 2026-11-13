@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => $preheader,
])
# {{ $headline }}

{{ $greeting }}

{{ $stats }}

{{ $next }}

@if ($price)
{{ $price }}
@endif

@component('mail::button', ['url' => $url])
{{ $cta }}
@endcomponent

@endcomponent
