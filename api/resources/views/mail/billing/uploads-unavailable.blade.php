@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.uploads_unavailable.preheader'),
])

{{ __('messages.mail.uploads_unavailable.greeting', ['name' => $name]) }}

{{ __('messages.mail.uploads_unavailable.intro', ['form' => $escapedFormTitle]) }}

@component('mail::panel')
@if ($fieldName !== '')
{{ __('messages.mail.uploads_unavailable.reason', ['field' => $escapedFieldName]) }}
@else
{{ __('messages.mail.uploads_unavailable.reason_generic') }}
@endif

{{ __('messages.mail.uploads_unavailable.seen') }}
@endcomponent

@if ($planLabel && $fileSizeMb)
{{ __('messages.mail.uploads_unavailable.offer', ['plan' => $planLabel, 'size' => $fileSizeMb]) }}
@else
{{ __('messages.mail.uploads_unavailable.offer_generic') }}
@endif

@component('mail::button', ['url' => $upgradeUrl])
{{ $planLabel ? __('messages.mail.signer_blocked.cta', ['plan' => $planLabel]) : __('messages.mail.signer_blocked.cta_generic') }}
@endcomponent

{{ __('messages.mail.uploads_unavailable.after') }}

@endcomponent
