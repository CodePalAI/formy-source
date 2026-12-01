@use('App\Service\Email\MailMarkdown')
@component('mail::message', ['mailSupport' => $mailSupport ?? null])
# {{ __('messages.mail.user_unblocked.heading') }}

{!! __('messages.mail.user_unblocked.greeting', ['name' => MailMarkdown::text($user->name)]) !!}

{{ __('messages.mail.user_unblocked.body') }}

**{{ __('messages.mail.user_unblocked.reason_label') }}**
{{ $reason }}

## {{ __('messages.mail.user_unblocked.tips_heading') }}

{{ __('messages.mail.user_unblocked.tips_intro') }}

- {!! __('messages.mail.user_unblocked.tip_titles') !!}
- {!! __('messages.mail.user_unblocked.tip_descriptions') !!}
- {{ __('messages.mail.user_unblocked.tip_no_passwords') }}
- {{ __('messages.mail.user_unblocked.tip_no_impersonation') }}

{{ __('messages.mail.user_unblocked.closing') }}

@component('mail::button', ['url' => config('app.url')])
{{ __('messages.mail.user_unblocked.cta') }}
@endcomponent

{{ __('messages.mail.user_unblocked.questions') }}

{{ __('messages.mail.user_unblocked.signature') }}<br>
{{ __('messages.mail.user_unblocked.team_suffix', ['app' => config('app.name')]) }}
@endcomponent