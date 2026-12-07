@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => $exhausted
        ? __('messages.mail.signature_quota.preheader_exhausted')
        : __('messages.mail.signature_quota.preheader_warning', ['count' => $remaining]),
])

{{ __('messages.mail.signature_quota.greeting', ['name' => $name]) }}

@if ($exhausted)
{{ __('messages.mail.signature_quota.exhausted_intro', ['period' => $periodLabel]) }}
@else
{{ __('messages.mail.signature_quota.warning_intro', ['period' => $periodLabel]) }}
@endif

@component('mail::panel')
{{ __('messages.mail.signature_quota.usage', ['used' => $used, 'allowance' => $allowance]) }}

{{ __('messages.mail.signature_quota.remaining', ['count' => $remaining]) }}
@if ($trialEndsOn)

{{ $exhausted
    ? __('messages.mail.signature_quota.trial_resumes', ['date' => $trialEndsOn, 'free' => $freeAllowance])
    : __('messages.mail.signature_quota.trial_ends_on', ['date' => $trialEndsOn, 'free' => $freeAllowance]) }}
@elseif ($exhausted && $resetsOn)

{{ __('messages.mail.signature_quota.resets_on', ['date' => $resetsOn]) }}
@endif
@endcomponent

@if ($exhausted)
{{ $trialEndsOn
    ? __('messages.mail.signature_quota.trial_exhausted_effect')
    : __('messages.mail.signature_quota.exhausted_effect') }}

{{ $resetsOn
    ? __('messages.mail.signature_quota.respondent_effect', ['date' => $resetsOn])
    : __('messages.mail.signature_quota.respondent_effect_undated') }}
@if (!empty($formTitles))

{{ trans_choice('messages.mail.signature_quota.live_forms_intro', count($formTitles) + $moreForms) }}

@foreach ($formTitles as $title)
- {{ $title }}
@endforeach
@if ($moreForms > 0)
- {{ trans_choice('messages.mail.signature_quota.live_forms_more', $moreForms, ['count' => $moreForms]) }}
@endif
@endif
@else
{{ __('messages.mail.signature_quota.warning_effect') }}
@endif

@if (!empty($trial))
{{ __('messages.mail.signature_quota.trial_offer', ['plan' => $trial['plan'], 'days' => $trial['days'], 'count' => $trial['count']]) }}

@component('mail::button', ['url' => $trial['url']])
{{ __('messages.mail.signature_quota.trial_cta', ['plan' => $trial['plan']]) }}
@endcomponent

{{ __('messages.mail.signature_quota.trial_note') }} [{{ __('messages.mail.signature_quota.trial_or_upgrade') }}]({{ $manageUrl }})
@else
@if ($contactSales)
{{ __('messages.mail.signature_quota.offer_unlimited', ['plan' => $planLabel]) }}
@elseif ($planLabel && $targetAllowance)
{{ __('messages.mail.signature_quota.offer', ['plan' => $planLabel, 'count' => $targetAllowance]) }}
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

{{ __('messages.mail.signature_quota.footer') }}

@endcomponent
