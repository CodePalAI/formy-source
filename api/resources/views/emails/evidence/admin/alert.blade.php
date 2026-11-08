@component('mail::message')
# {{ __('evidence_admin.alerts.' . $code . '.title', ['code' => $code]) }}

{{ __('evidence_admin.alerts.' . $code . '.body', ['code' => $code]) }}

@component('mail::panel')
@foreach($context as $key => $value)
**{{ $key }}:** {{ is_scalar($value) || $value === null ? (string) $value : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) }}

@endforeach
@endcomponent
@endcomponent
