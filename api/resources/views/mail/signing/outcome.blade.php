@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __(
        $completed
            ? match ($copy) {
                'attach' => 'messages.mail.signing_outcome.preheader_completed_attach',
                'link' => 'messages.mail.signing_outcome.preheader_completed_link',
                default => 'messages.mail.signing_outcome.preheader_completed',
            }
            : 'messages.mail.signing_outcome.preheader_declined',
        ['form' => $form->title],
    ),
])

{{ __('messages.mail.signing_outcome.greeting') }}

@if($completed)
{!! __('messages.mail.signing_outcome.completed_intro', ['form' => MailMarkdown::text($form->title)]) !!}

@if($copy === 'attach')
{{ __($recordPage ? 'messages.mail.signing_outcome.copy_attach' : 'messages.mail.signing_outcome.copy_attach_no_record') }}
@elseif($copy === 'link')
{{ __($tooLarge ? 'messages.mail.signing_outcome.copy_link' : 'messages.mail.signing_outcome.copy_link_ready') }}

@component('mail::button', ['url' => $downloadUrl])
{{ __('messages.mail.signing_outcome.copy_link_cta') }}
@endcomponent

@if($linkExpiresOn)
{{ __('messages.mail.signing_outcome.copy_link_expiry', ['date' => $linkExpiresOn]) }}
@endif
@else
{{ __($forOwner ? 'messages.mail.signing_outcome.copy_none_owner' : 'messages.mail.signing_outcome.copy_none') }}
@endif

@if(! empty($parties))
**{{ __('messages.mail.signing_outcome.parties_heading') }}**

{{-- The copy wraps each name in <span dir="auto">, so a Latin name in a
     Hebrew line, or the other way round, keeps its own direction and leaves
     the date whole. --}}
@foreach($parties as $party)
@if($party['date'])
- {!! __('messages.mail.signing_outcome.party_line', ['name' => MailMarkdown::text($party['name']), 'date' => MailMarkdown::text($party['date'])]) !!}
@else
- <span dir="auto">{!! MailMarkdown::text($party['name']) !!}</span>
@endif
@endforeach
@endif
@else
{!! __('messages.mail.signing_outcome.declined_intro', ['form' => MailMarkdown::text($form->title)]) !!}

@if($declinedBy)
{!! __('messages.mail.signing_outcome.declined_by', ['name' => MailMarkdown::text($declinedBy)]) !!}
@endif

@if($reason)
**{{ __('messages.mail.signing_outcome.reason_heading') }}**

{{-- Typed by the person who declined, in whichever language they wrote. --}}
@component('mail::panel', ['dir' => 'auto'])
{!! MailMarkdown::text($reason) !!}
@endcomponent
@endif

{{ __($forOwner ? 'messages.mail.signing_outcome.declined_note_owner' : 'messages.mail.signing_outcome.declined_note') }}
@endif

@if($forOwner && $dashboardUrl)
@component('mail::button', ['url' => $dashboardUrl])
{{ __('messages.mail.signing_outcome.owner_cta') }}
@endcomponent
@endif

@if($copy === 'link' && $downloadUrl)
{{-- The button is the way in; this is for mail clients that strip it. The
     URL is a bare LTR token inside RTL text, so it sits in an ltr panel. --}}
@slot('subcopy')
{{ __('messages.mail.signing_outcome.link_fallback') }}

@component('mail::panel', ['dir' => 'ltr'])
{{ $downloadUrl }}
@endcomponent
@endslot
@endif
@endcomponent
