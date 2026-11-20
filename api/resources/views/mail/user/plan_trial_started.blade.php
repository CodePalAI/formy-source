@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.plan_trial_started.preheader', ['plan' => $planName, 'days' => $days]),
])
# {{ __('messages.mail.plan_trial_started.heading', ['plan' => $planName, 'days' => $days]) }}

{{ __('messages.mail.plan_trial_started.greeting', ['name' => $greetingName]) }}

{{ __('messages.mail.plan_trial_started.' . ($accepted ? 'body_accepted' : 'body'), ['plan' => $planName, 'days' => $days]) }}

**{{ __('messages.mail.plan_trial_started.ends_at_label') }}** {{ $accessEndsAt->copy()->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))->isoFormat('LL') }}

{{ __('messages.mail.plan_trial_started.what_you_get', ['plan' => $planName]) }}

@component('mail::button', ['url' => $pricingUrl])
{{ __('messages.mail.plan_trial_started.cta', ['plan' => $planName]) }}
@endcomponent

{{ __('messages.mail.plan_trial_started.no_charge', ['count' => $freeSigned]) }}

{{ __('messages.mail.plan_trial_started.signature') }}<br>
{{ __('messages.mail.plan_trial_started.team_suffix', ['app' => config('app.name')]) }}
@endcomponent
