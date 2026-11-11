@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.plan_grant_offer.preheader', ['plan' => $planName, 'duration' => $durationLabel]),
])
# {{ __('messages.mail.plan_grant_offer.heading', ['plan' => $planName]) }}

{{ __('messages.mail.plan_grant_offer.greeting', ['name' => $greetingName]) }}

{{ __('messages.mail.plan_grant_offer.body', ['plan' => $planName, 'duration' => $durationLabel]) }}

@component('mail::panel')
**{{ __('messages.mail.plan_grant_offer.summary_plan') }}** {{ $planName }}

**{{ __('messages.mail.plan_grant_offer.summary_duration') }}** {{ $durationLabel }}

**{{ __('messages.mail.plan_grant_offer.summary_price') }}** {{ __('messages.mail.plan_grant_offer.summary_price_value') }}
@endcomponent

{{ __('messages.mail.plan_grant_offer.how_it_works') }}

@component('mail::button', ['url' => $acceptUrl])
{{ __('messages.mail.plan_grant_offer.cta') }}
@endcomponent

{{ trans_choice('messages.mail.plan_grant_offer.deadline', $deadlineDays, ['days' => $deadlineDays, 'date' => $offerExpiresAt->isoFormat('LL')]) }}

{{ __('messages.mail.plan_grant_offer.after_accept', ['duration' => $durationLabel, 'date' => $previewEndsAt->isoFormat('LL')]) }}

{{ __('messages.mail.plan_grant_offer.no_charge') }}

{{ __('messages.mail.plan_grant_offer.at_the_end', ['plan' => $planName]) }}

{{ __('messages.mail.plan_grant_offer.signature') }}<br>
{{ __('messages.mail.plan_grant_offer.team_suffix', ['app' => config('app.name')]) }}

{{-- The button is the primary path; this is the fallback for clients that
     strip it. The URL is a bare LTR token inside RTL Hebrew, so it goes in an
     ltr panel to stop BiDi reordering from mangling the token. --}}
@slot('subcopy')
{{ __('messages.mail.plan_grant_offer.button_fallback', ['action' => __('messages.mail.plan_grant_offer.cta')]) }}

@component('mail::panel', ['dir' => 'ltr'])
{{ $acceptUrl }}
@endcomponent
@endslot
@endcomponent
