@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('messages.morning.partner.ownership.preheader', ['minutes' => $ttlMinutes]),
])
# {{ __('messages.morning.partner.ownership.headline') }}

{{ __('messages.morning.partner.ownership.intro', ['requester' => $requester, 'workspace' => $workspace]) }}

{{-- A value to transcribe: mono and forced LTR so RTL text cannot reorder it. --}}
@component('mail::panel', ['variant' => 'code', 'dir' => 'ltr'])
{{ $code }}
@endcomponent

{{ __('messages.morning.partner.ownership.ttl', ['minutes' => $ttlMinutes]) }}

{{ __('messages.morning.partner.ownership.ignore') }}

{{ __('messages.mail.support.keep_code_private') }}

@endcomponent
