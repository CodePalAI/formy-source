@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => $orgName,
])

@foreach($paragraphs as $paragraph)
{!! nl2br(MailMarkdown::text($paragraph), false) !!}

@endforeach
@component('mail::button', ['url' => $portalUrl])
{{ __('employees.mail.button') }}
@endcomponent

{{ __('employees.mail.personal') }}
@if(!empty($expiresOn))
{{ __('employees.mail.expires', ['date' => $expiresOn]) }}
@endif

@endcomponent
