@use('App\Service\Email\MailMarkdown')
@component('mail::message', ['mailSupport' => $mailSupport ?? null])
{{ __('messages.mail.account_claimed.greeting') }}

{!! __('messages.mail.account_claimed.intro', ['provider' => MailMarkdown::text($provider), 'email' => MailMarkdown::text($email)]) !!}

- {!! __('messages.mail.account_claimed.item_password', ['provider' => MailMarkdown::text($provider)]) !!}
- {{ __('messages.mail.account_claimed.item_identities') }}
- {{ __('messages.mail.account_claimed.item_two_factor') }}
- {{ __('messages.mail.account_claimed.item_tokens') }}
- {{ __('messages.mail.account_claimed.item_sessions') }}
- {{ __('messages.mail.account_claimed.item_invites') }}

{{ __('messages.mail.account_claimed.restore') }}

{{ __('messages.mail.account_claimed.review') }}

@component('mail::button', ['url' => $url])
{{ __('messages.mail.account_claimed.cta') }}
@endcomponent
@endcomponent
