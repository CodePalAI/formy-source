@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => __('annual_report.mail.invitation.preheader'),
])

{!! __('annual_report.mail.invitation.greeting', ['name' => MailMarkdown::text($clientName)]) !!}

{!! __('annual_report.mail.invitation.intro', [
    'sender' => MailMarkdown::text($senderName),
    'office' => MailMarkdown::text($officeName),
    'year' => $taxYear ? __('annual_report.mail.invitation.year', ['year' => $taxYear]) : '',
]) !!}

{!! __('annual_report.mail.invitation.' . $how, ['hint' => MailMarkdown::text($hint)]) !!}

@component('mail::button', ['url' => $signingUrl])
{{ __('annual_report.mail.invitation.cta') }}
@endcomponent

@if($expiresAt)
{{ __('annual_report.mail.invitation.expiry', ['date' => $expiresAt->copy()->timezone('Asia/Jerusalem')->format('d/m/Y')]) }}
@endif

{{ __('annual_report.mail.invitation.personal') }}

{{ __('annual_report.mail.invitation.not_you') }}

@endcomponent
