@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.' . $copy . '.preheader', ['count' => $freeSigned]),
])
# {{ __('messages.mail.' . $copy . '.heading', ['plan' => $planName]) }}

{{ __('messages.mail.' . $copy . '.greeting', ['name' => $greetingName]) }}

{{ __('messages.mail.' . $copy . '.body', ['plan' => $planName]) }}

@if (!empty($trialSummary))
@include('mail.user.partials.trial-summary', ['summary' => $trialSummary, 'freeSigned' => $trialSummary['free_signed'] ?? $freeSigned, 'checkoutPlan' => $checkoutPlan, 'consequence' => 'free_now'])

@component('mail::button', ['url' => $trialSummary['checkout_url']])
{{ __('messages.mail.plan_trial_summary.cta', ['plan' => $checkoutPlan]) }}
@endcomponent

[{{ __('messages.mail.plan_trial_summary.compare') }}]({{ $pricingUrl }})
@else
@if ($copy === 'plan_trial_ended')
{{ __('messages.mail.plan_trial_summary.free_now', ['count' => $freeSigned]) }}

@endif
{{ __('messages.mail.' . $copy . '.invite', ['plan' => $planName]) }}

@component('mail::button', ['url' => $pricingUrl])
{{ __('messages.mail.' . $copy . '.cta', ['plan' => $planName]) }}
@endcomponent
@endif

{{ __('messages.mail.' . $copy . '.reassure') }}

{{ __('messages.mail.' . $copy . '.thanks', ['plan' => $planName]) }}

{{ __('messages.mail.' . $copy . '.signature') }}<br>
{{ __('messages.mail.' . $copy . '.team_suffix', ['app' => config('app.name')]) }}
@endcomponent
