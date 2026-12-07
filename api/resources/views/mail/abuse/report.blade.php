@component('mail::message')

# {{ __('messages.abuse_report.mail_heading') }}

{{ __('messages.abuse_report.mail_intro', ['app' => $appName]) }}

---

**{{ __('messages.abuse_report.mail_label_reason') }}:** {{ $payload['reason'] ?? '—' }}

**{{ __('messages.abuse_report.mail_label_reported_url') }}:** {{ $payload['reported_url'] ?? '—' }}

**{{ __('messages.abuse_report.mail_label_details') }}:**

> {!! nl2br(e($payload['details'] ?? '')) !!}

@if(! empty($payload['reporter_email']))
**{{ __('messages.abuse_report.mail_label_reporter') }}:** {{ $payload['reporter_email'] }}
@endif

---

**{{ __('messages.abuse_report.mail_label_meta') }}**

- **{{ __('messages.abuse_report.mail_meta_submitted_at') }}:** {{ $meta['submitted_at'] ?? '—' }}
- **{{ __('messages.abuse_report.mail_meta_ip') }}:** {{ $meta['ip'] ?? '—' }}
- **{{ __('messages.abuse_report.mail_meta_referer') }}:** {{ $meta['referer'] ?? '—' }}
- **{{ __('messages.abuse_report.mail_meta_user_agent') }}:** {{ $meta['user_agent'] ?? '—' }}

@if(! empty($payload['reporter_email']))
{{ __('messages.abuse_report.mail_reply_hint') }}
@endif

@endcomponent
