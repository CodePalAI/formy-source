@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'mailUnsubscribeUrl' => $mailUnsubscribeUrl ?? null,
    'preheader' => __('messages.mail.discount_request_rejected.preheader'),
])
# {{ __('messages.mail.discount_request_rejected.heading') }}

@if($greetingName !== '')
{!! __('messages.mail.discount_request_rejected.greeting', ['name' => MailMarkdown::text($greetingName)]) !!}
@else
{{ __('messages.mail.discount_request_rejected.greeting_anonymous') }}
@endif

{{ __('messages.mail.discount_request_rejected.body') }}

@component('mail::panel')
**{{ __('messages.mail.discount_request_rejected.reason_label') }}**
{!! nl2br(MailMarkdown::text($reason)) !!}
@endcomponent

{{ __('messages.mail.discount_request_rejected.next') }}

@component('mail::button', ['url' => $actionUrl])
{{ __('messages.mail.discount_request_rejected.cta') }}
@endcomponent

{{ __('messages.mail.discount_request_rejected.signature') }}<br>
{{ __('messages.mail.discount_request_rejected.team_suffix', ['app' => config('app.name')]) }}
@endcomponent
