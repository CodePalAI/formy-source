@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => $exhausted
        ? __('messages.mail.storage_quota.preheader_exhausted', ['workspace' => $workspaceName])
        : __('messages.mail.storage_quota.preheader_warning', ['workspace' => $workspaceName, 'remaining' => $remaining]),
])

{{ __('messages.mail.storage_quota.greeting', ['name' => $name]) }}

@if ($exhausted)
{{ __('messages.mail.storage_quota.exhausted_intro', ['workspace' => $escapedWorkspaceName]) }}
@else
{{ __('messages.mail.storage_quota.warning_intro', ['workspace' => $escapedWorkspaceName]) }}
@endif

@component('mail::panel')
{{ __('messages.mail.storage_quota.usage', ['used' => $used, 'limit' => $limit]) }}

{{ __('messages.mail.storage_quota.remaining', ['remaining' => $remaining]) }}
@endcomponent

@if ($exhausted)
{{ __('messages.mail.storage_quota.exhausted_effect') }}
@if (!empty($formTitles))

{{ trans_choice('messages.mail.storage_quota.live_forms_intro', count($formTitles) + $moreForms) }}

@foreach ($formTitles as $title)
- {{ $title }}
@endforeach
@if ($moreForms > 0)
- {{ trans_choice('messages.mail.signature_quota.live_forms_more', $moreForms, ['count' => $moreForms]) }}
@endif
@endif
@else
{{ __('messages.mail.storage_quota.warning_effect') }}
@endif

@if (!empty($trial))
@if ($trial['storage'])
{{ __('messages.mail.storage_quota.trial_offer', ['plan' => $trial['plan'], 'days' => $trial['days'], 'storage' => $trial['storage']]) }}
@else
{{ __('messages.mail.storage_quota.trial_offer_generic', ['plan' => $trial['plan'], 'days' => $trial['days']]) }}
@endif

@component('mail::button', ['url' => $trial['url']])
{{ __('messages.mail.signature_quota.trial_cta', ['plan' => $trial['plan']]) }}
@endcomponent

{{ __('messages.mail.signature_quota.trial_note') }} [{{ __('messages.mail.signature_quota.trial_or_upgrade') }}]({{ $manageUrl }})
@else
@if ($contactSales)
{{ __('messages.mail.storage_quota.offer_unlimited', ['plan' => $planLabel]) }}
@elseif ($planLabel && $planStorage)
{{ __('messages.mail.storage_quota.offer', ['plan' => $planLabel, 'storage' => $planStorage]) }}
@endif

@component('mail::button', ['url' => $manageUrl])
@if ($contactSales)
{{ __('messages.mail.signature_quota.cta_unlimited', ['plan' => $planLabel]) }}
@elseif ($planLabel)
{{ __('messages.mail.signature_quota.cta_checkout', ['plan' => $planLabel]) }}
@else
{{ __('messages.mail.signature_quota.cta') }}
@endif
@endcomponent
@endif

{{ __('messages.mail.storage_quota.footer') }}

@endcomponent
