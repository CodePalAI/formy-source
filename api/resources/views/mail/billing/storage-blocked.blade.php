@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('messages.mail.storage_blocked.preheader'),
])

{{ __('messages.mail.storage_blocked.greeting', ['name' => $name]) }}

@if ($publisher)
{{ __('messages.mail.storage_blocked.publisher_intro', ['form' => $escapedFormTitle]) }}

@component('mail::panel')
{{ __('messages.mail.storage_blocked.reason', ['workspace' => $escapedWorkspaceName, 'used' => $used, 'limit' => $limit]) }}

{{ __('messages.mail.storage_blocked.lost') }}
@endcomponent

{{ __('messages.mail.storage_blocked.publisher_ask') }}

@component('mail::button', ['url' => $upgradeUrl])
{{ __('messages.mail.storage_blocked.publisher_cta') }}
@endcomponent

{{ __('messages.mail.storage_blocked.publisher_after') }}
@else
{{ __('messages.mail.storage_blocked.intro', ['form' => $escapedFormTitle]) }}

@component('mail::panel')
{{ __('messages.mail.storage_blocked.reason', ['workspace' => $escapedWorkspaceName, 'used' => $used, 'limit' => $limit]) }}

{{ __('messages.mail.storage_blocked.lost') }}
@endcomponent

@if (!empty($trial))
@if ($trial['storage'])
{{ __('messages.mail.storage_blocked.trial_offer', ['plan' => $trial['plan'], 'days' => $trial['days'], 'storage' => $trial['storage']]) }}
@else
{{ __('messages.mail.storage_blocked.trial_offer_generic', ['plan' => $trial['plan'], 'days' => $trial['days']]) }}
@endif

@component('mail::button', ['url' => $trial['url']])
{{ __('messages.mail.signer_blocked.trial_cta', ['plan' => $trial['plan']]) }}
@endcomponent

{{ __('messages.mail.signer_blocked.trial_note') }} [{{ __('messages.mail.signer_blocked.trial_or_upgrade') }}]({{ $upgradeUrl }})
@else
@if ($contactSales)
{{ __('messages.mail.storage_blocked.offer_unlimited', ['plan' => $planLabel]) }}
@elseif ($planLabel && $planStorage)
{{ __('messages.mail.storage_blocked.offer', ['plan' => $planLabel, 'storage' => $planStorage]) }}
@else
{{ __('messages.mail.storage_blocked.offer_generic') }}
@endif

@component('mail::button', ['url' => $upgradeUrl])
@if ($contactSales)
{{ __('messages.mail.signer_blocked.cta_unlimited', ['plan' => $planLabel]) }}
@elseif ($planLabel)
{{ __('messages.mail.signer_blocked.cta', ['plan' => $planLabel]) }}
@else
{{ __('messages.mail.signer_blocked.cta_generic') }}
@endif
@endcomponent
@endif

{{ __('messages.mail.storage_blocked.after') }}
@endif

@endcomponent
