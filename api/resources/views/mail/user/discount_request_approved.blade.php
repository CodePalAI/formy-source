@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.discount_request_approved.preheader', ['percent' => $percent]),
])
# {{ __('messages.mail.discount_request_approved.heading', ['percent' => $percent]) }}

@if($greetingName !== '')
{!! __('messages.mail.discount_request_approved.greeting', ['name' => MailMarkdown::text($greetingName)]) !!}
@else
{{ __('messages.mail.discount_request_approved.greeting_anonymous') }}
@endif

{{ __('messages.mail.discount_request_approved.body', ['percent' => $percent]) }}

@if($state === 'active')
{{ __('messages.mail.discount_request_approved.active') }}
@elseif($state === 'trialing')
@if($trialEndsAt)
{{ __('messages.mail.discount_request_approved.trialing_dated', ['date' => $trialEndsAt->isoFormat('LL')]) }}
@else
{{ __('messages.mail.discount_request_approved.trialing') }}
@endif
@else
{{ __('messages.mail.discount_request_approved.none') }}
@endif

{{ __('messages.mail.discount_request_approved.duration') }}

@component('mail::button', ['url' => $actionUrl])
{{ $state === 'none' ? __('messages.mail.discount_request_approved.cta_checkout') : __('messages.mail.discount_request_approved.cta_billing') }}
@endcomponent

{{ __('messages.mail.discount_request_approved.signature') }}<br>
{{ __('messages.mail.discount_request_approved.team_suffix', ['app' => config('app.name')]) }}

@slot('subcopy')
{{ __('messages.mail.discount_request_approved.button_fallback') }}

@component('mail::panel', ['dir' => 'ltr'])
{{ $actionUrl }}
@endcomponent
@endslot
@endcomponent
