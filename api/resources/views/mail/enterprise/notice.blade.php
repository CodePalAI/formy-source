@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => $preheader,
])

{{ __('enterprise.mail.greeting') }}

@foreach ($bodyLines as $line)
{{ $line }}

@endforeach
@if ($actionUrl)
@component('mail::button', ['url' => $actionUrl])
{{ $actionLabel ?? __('enterprise.mail.usage_link') }}
@endcomponent
@endif

{{ __('enterprise.mail.signoff') }}

@endcomponent
