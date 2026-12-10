@use('App\Service\Email\MailMarkdown')
@component('mail::message')

# {{ __('messages.abuse_report.mail_heading') }}

{{ __('messages.abuse_report.mail_intro', ['app' => $appName]) }}

---

**{{ __('messages.abuse_report.mail_label_reason') }}:** {!! MailMarkdown::text($payload['reason'] ?? '—') !!}

**{{ __('messages.abuse_report.mail_label_reported_url') }}:** {!! MailMarkdown::text($payload['reported_url'] ?? '—') !!}

**{{ __('messages.abuse_report.mail_label_details') }}:**

> {!! MailMarkdown::htmlBlock(nl2br(MailMarkdown::text($payload['details'] ?? ''))) !!}

@if(! empty($payload['reporter_email']))
**{{ __('messages.abuse_report.mail_label_reporter') }}:** {!! MailMarkdown::text($payload['reporter_email']) !!}
@endif

---

**{{ __('messages.abuse_report.mail_label_meta') }}**

- **{{ __('messages.abuse_report.mail_meta_submitted_at') }}:** {{ $meta['submitted_at'] ?? '—' }}
- **{{ __('messages.abuse_report.mail_meta_ip') }}:** {!! MailMarkdown::text($meta['ip'] ?? '—') !!}
- **{{ __('messages.abuse_report.mail_meta_referer') }}:** {!! MailMarkdown::text($meta['referer'] ?? '—') !!}
- **{{ __('messages.abuse_report.mail_meta_user_agent') }}:** {!! MailMarkdown::text($meta['user_agent'] ?? '—') !!}

@if(! empty($payload['reporter_email']))
{{ __('messages.abuse_report.mail_reply_hint') }}
@endif

@endcomponent
