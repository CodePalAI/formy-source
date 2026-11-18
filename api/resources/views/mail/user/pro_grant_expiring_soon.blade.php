@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.' . $copy . '.preheader', ['plan' => $planName, 'count' => $freeSigned]),
])
# {{ __('messages.mail.' . $copy . '.heading', ['plan' => $planName]) }}

{{ __('messages.mail.' . $copy . '.greeting', ['name' => $greetingName]) }}

{{ trans_choice('messages.mail.' . $copy . '.body', $daysLeft, ['days' => $daysLeft, 'plan' => $planName, 'time' => $endsAtTime ?? '']) }}

**{{ __('messages.mail.' . $copy . '.ends_at_label') }}** {{ $accessEndsAt->copy()->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))->isoFormat(isset($endsAtTime) ? 'LL, HH:mm' : 'LL') }}

@if (!empty($trialSummary))
@include('mail.user.partials.trial-summary', ['summary' => $trialSummary, 'freeSigned' => $trialSummary['free_signed'] ?? $freeSigned, 'checkoutPlan' => $checkoutPlan, 'consequence' => 'free_keeps'])

@component('mail::button', ['url' => $trialSummary['checkout_url']])
{{ __('messages.mail.plan_trial_summary.cta', ['plan' => $checkoutPlan]) }}
@endcomponent

[{{ __('messages.mail.plan_trial_summary.compare') }}]({{ $pricingUrl }})
@else
@if (in_array($copy, ['plan_trial_expiring_soon', 'plan_trial_last_day'], true))
{{ __('messages.mail.plan_trial_summary.free_keeps', ['count' => $freeSigned]) }}

@endif
{{ __('messages.mail.' . $copy . '.invite', ['plan' => $planName]) }}

@component('mail::button', ['url' => $pricingUrl])
{{ __('messages.mail.' . $copy . '.cta') }}
@endcomponent
@endif

{{ __('messages.mail.' . $copy . '.no_action') }}

{{ __('messages.mail.' . $copy . '.signature') }}<br>
{{ __('messages.mail.' . $copy . '.team_suffix', ['app' => config('app.name')]) }}
@endcomponent
