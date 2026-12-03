@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('messages.mail.signer_blocked.preheader'),
])

{{ __('messages.mail.signer_blocked.greeting', ['name' => $name]) }}

@if ($publisher)
{{ __('messages.mail.signer_blocked.publisher_intro', ['form' => $escapedFormTitle]) }}

@component('mail::panel')
{{ __('messages.mail.signer_blocked.publisher_reason', ['allowance' => $allowance, 'period' => $periodLabel]) }}
@if (!empty($trialEndsOn))

{{ __('messages.mail.signer_blocked.trial_resumes', ['date' => $trialEndsOn, 'free' => $freeAllowance]) }}
@endif

{{ __('messages.mail.signer_blocked.lost') }}
@endcomponent

{{ __('messages.mail.signer_blocked.publisher_ask') }}

@component('mail::button', ['url' => $upgradeUrl])
{{ __('messages.mail.signer_blocked.publisher_cta') }}
@endcomponent

{{ __('messages.mail.signer_blocked.publisher_after') }}
@else
{{ __('messages.mail.signer_blocked.intro', ['form' => $escapedFormTitle]) }}

@component('mail::panel')
{{ __('messages.mail.signer_blocked.reason', ['allowance' => $allowance, 'period' => $periodLabel]) }}
@if (!empty($trialEndsOn))

{{ __('messages.mail.signer_blocked.trial_resumes', ['date' => $trialEndsOn, 'free' => $freeAllowance]) }}
@endif

{{ __('messages.mail.signer_blocked.lost') }}
@endcomponent

@if (!empty($trial))
{{ __('messages.mail.signer_blocked.trial_offer', ['plan' => $trial['plan'], 'days' => $trial['days'], 'count' => $trial['count']]) }}

@component('mail::button', ['url' => $trial['url']])
{{ __('messages.mail.signer_blocked.trial_cta', ['plan' => $trial['plan']]) }}
@endcomponent

{{ __('messages.mail.signer_blocked.trial_note') }} [{{ __('messages.mail.signer_blocked.trial_or_upgrade') }}]({{ $upgradeUrl }})
@else
@if ($contactSales)
{{ __('messages.mail.signer_blocked.offer_unlimited', ['plan' => $planLabel]) }}
@elseif ($planLabel && $planAllowance)
{{ __('messages.mail.signer_blocked.offer', ['plan' => $planLabel, 'count' => $planAllowance]) }}
@else
{{ __('messages.mail.signer_blocked.offer_generic') }}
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

{{ __('messages.mail.signer_blocked.after') }}
@endif

@endcomponent
