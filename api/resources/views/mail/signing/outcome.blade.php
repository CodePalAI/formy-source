@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __(
        $completed
            ? 'messages.mail.signing_outcome.preheader_completed'
            : 'messages.mail.signing_outcome.preheader_declined',
        ['form' => $form->title],
    ),
])

{{ __('messages.mail.signing_outcome.greeting') }}

@if($completed)
{!! __('messages.mail.signing_outcome.completed_intro', ['form' => MailMarkdown::text($form->title)]) !!}

{{ __('messages.mail.signing_outcome.completed_note') }}
@else
{!! __('messages.mail.signing_outcome.declined_intro', ['form' => MailMarkdown::text($form->title)]) !!}

@if($declinedBy)
{!! __('messages.mail.signing_outcome.declined_by', ['name' => MailMarkdown::text($declinedBy)]) !!}
@endif

@if($reason)
@component('mail::panel')
{!! MailMarkdown::text($reason) !!}
@endcomponent
@endif

{{ __('messages.mail.signing_outcome.declined_note') }}
@endif

@endcomponent
