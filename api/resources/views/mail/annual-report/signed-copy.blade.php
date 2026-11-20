@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
])

{!! __('annual_report.mail.signed_copy.greeting', ['name' => MailMarkdown::text($recipientName)]) !!}

@if($signer)
{{ __('annual_report.mail.signed_copy.signer_intro') }}

@if(! $attached)
{{ __('annual_report.mail.signed_copy.signer_link') }}
@endif
@else
{!! __('annual_report.mail.signed_copy.representative_intro', [
    'client' => MailMarkdown::text($clientName),
    'form' => MailMarkdown::text($formTitle),
]) !!}

@if(! $attached)
{{ __('annual_report.mail.signed_copy.representative_link') }}
@endif

@if($requestUrl)
@component('mail::button', ['url' => $requestUrl])
{{ __('annual_report.mail.signed_copy.representative_cta') }}
@endcomponent
@endif

{{ __('annual_report.mail.signed_copy.representative_next') }}
@endif

@component('mail::panel', ['dir' => 'ltr'])
{{ __('annual_report.mail.signed_copy.fingerprint', ['sha' => $pdfSha256]) }}
@endcomponent

{{ __('annual_report.mail.signed_copy.locked') }}

@endcomponent
