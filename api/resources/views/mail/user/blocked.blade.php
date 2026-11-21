@use('App\Service\Email\MailMarkdown')
@component('mail::message', ['mailSupport' => $mailSupport ?? null])
# {{ __('messages.mail.user_blocked.heading') }}

{!! __('messages.mail.user_blocked.greeting', ['name' => MailMarkdown::text($user->name)]) !!}

{{ __('messages.mail.user_blocked.body') }}

**{{ __('messages.mail.user_blocked.reason_label') }}**
{{ $reason }}

## {{ __('messages.mail.user_blocked.review_heading') }}

{!! __('messages.mail.user_blocked.review_body') !!}

- {!! __('messages.mail.user_blocked.item_purpose') !!}
- {!! __('messages.mail.user_blocked.item_screenshots') !!}
- {!! __('messages.mail.user_blocked.item_context') !!}
- {!! __('messages.mail.user_blocked.item_proof') !!}

{!! __('messages.mail.user_blocked.review_more_proof') !!}

{{ __('messages.mail.user_blocked.review_sla') }}

@component('mail::button', ['url' => config('app.url')])
{{ __('messages.mail.user_blocked.cta') }}
@endcomponent

{{ __('messages.mail.user_blocked.signature') }}<br>
{{ __('messages.mail.user_blocked.team_suffix', ['app' => config('app.name')]) }}
@endcomponent