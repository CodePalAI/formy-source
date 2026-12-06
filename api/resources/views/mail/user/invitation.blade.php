@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('messages.mail.user_invitation.preheader', ['workspace' => $workspaceName]),
])

# {{ __('messages.mail.user_invitation.heading', ['workspace' => $workspaceName, 'app' => config('app.name')]) }}

{{ __('messages.mail.user_invitation.greeting') }}

{{ __('messages.mail.user_invitation.body', ['workspace' => $workspaceName, 'app' => config('app.name')]) }}

{{ __('messages.mail.user_invitation.cta') }}

@component('mail::button', ['url' => $inviteLink])
{{ __('messages.mail.user_invitation.accept') }}
@endcomponent

{{ __('messages.mail.user_invitation.closing') }}

{{ __('messages.mail.user_invitation.signature', ['app' => config('app.name')]) }}

@endcomponent