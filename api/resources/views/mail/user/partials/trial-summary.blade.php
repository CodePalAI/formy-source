@component('mail::panel')
**{{ __('messages.mail.' . ($heading ?? 'plan_trial_summary.used_heading')) }}**<br>
@if (($summary['forms'] ?? 0) > 0)
{{ __('messages.mail.plan_trial_summary.used_forms', ['count' => $summary['forms']]) }}<br>
@endif
@if (($summary['signed'] ?? 0) > 0)
{{ __('messages.mail.plan_trial_summary.used_signed', ['count' => $summary['signed']]) }}<br>
@endif
{{ __('messages.mail.plan_trial_summary.used_responses', ['count' => $summary['responses']]) }}
@endcomponent
@if (empty($panelOnly))

{{ __('messages.mail.plan_trial_summary.' . ($consequence ?? 'free_keeps'), ['count' => $freeSigned]) }}

{{ __('messages.mail.plan_trial_summary.fit', ['plan' => $checkoutPlan, 'count' => $summary['checkout_signed']]) }}
@endif
