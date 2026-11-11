@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.plan_trial_midpoint.preheader', ['date' => $endsAt]),
])
# {{ __('messages.mail.plan_trial_midpoint.heading', ['plan' => $planName]) }}

{{ __('messages.mail.plan_trial_midpoint.greeting', ['name' => $greetingName]) }}

@if (!empty($trialSummary))
{{ __('messages.mail.plan_trial_midpoint.body', ['plan' => $planName, 'date' => $endsAt]) }}

@include('mail.user.partials.trial-summary', ['summary' => $trialSummary, 'heading' => 'plan_trial_midpoint.so_far_heading', 'panelOnly' => true])
@else
{{ __('messages.mail.plan_trial_midpoint.body_unused', ['plan' => $planName, 'date' => $endsAt]) }}
@endif

{{ __('messages.mail.plan_trial_started.what_you_get', ['plan' => $planName]) }}

@component('mail::button', ['url' => $formsUrl])
{{ __('messages.mail.plan_trial_midpoint.cta') }}
@endcomponent

@if (!empty($trialSummary) && !empty($trialSummary['checkout_url']))
{{ __('messages.mail.plan_trial_midpoint.decided') }} [{{ __('messages.mail.plan_trial_midpoint.decided_link', ['plan' => $checkoutPlan]) }}]({{ $trialSummary['checkout_url'] }})

@endif
{{ trans_choice('messages.mail.plan_trial_midpoint.no_action', $reminderDays, ['days' => $reminderDays]) }}

{{ __('messages.mail.plan_trial_midpoint.signature') }}<br>
{{ __('messages.mail.plan_trial_midpoint.team_suffix', ['app' => config('app.name')]) }}
@endcomponent
