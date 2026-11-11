@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __(
        $isCopy
            ? 'messages.mail.signing_invitation.preheader_copy'
            : ($isSignature
                ? 'messages.mail.signing_invitation.preheader_sign'
                : 'messages.mail.signing_invitation.preheader_approve'),
        ['form' => $form->title],
    ),
])

{!! __('messages.mail.signing_invitation.greeting', ['name' => MailMarkdown::text($participant->name ?: __('messages.mail.signing_invitation.fallback_name'))]) !!}

@if($isCopy)
{!! __('messages.mail.signing_invitation.intro_copy', ['sender' => MailMarkdown::text($ownerName ?: config('app.name')), 'form' => MailMarkdown::text($form->title)]) !!}
@else
{!! __($isSignature ? 'messages.mail.signing_invitation.intro_sign' : 'messages.mail.signing_invitation.intro_approve', ['sender' => MailMarkdown::text($ownerName ?: config('app.name')), 'form' => MailMarkdown::text($form->title)]) !!}
@endif

@component('mail::button', ['url' => $signingUrl])
@if($isCopy)
{{ __('messages.mail.signing_invitation.cta_copy') }}
@else
{{ __($isSignature ? 'messages.mail.signing_invitation.cta_sign' : 'messages.mail.signing_invitation.cta_approve') }}
@endif
@endcomponent

@if($expiresAt && !$isCopy)
{{ __('messages.mail.signing_invitation.expiry', ['date' => $expiresAt->format('d/m/Y')]) }}
@endif

{{ __('messages.mail.signing_invitation.personal_link') }}

@if(!$isCopy)
{{ __('messages.mail.signing_invitation.not_you') }}
@endif

@if(!empty($ownerEmail))
{{ __('messages.mail.support.document_sender') }}
@endif

@endcomponent
