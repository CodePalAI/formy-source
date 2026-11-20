@component('mail::message')

# {{ __(($isCallback ?? false) ? 'messages.sales_contact.callback_mail_heading' : 'messages.sales_contact.mail_heading') }}

{{ __('messages.sales_contact.mail_intro', ['app' => $appName]) }}
@if($isCallback ?? false)

{{ __('messages.sales_contact.mail_callback_hint') }}
@endif

---

**{{ __('messages.sales_contact.mail_label_request_type') }}:** {{ __(($isCallback ?? false) ? 'messages.sales_contact.mail_request_type_callback' : 'messages.sales_contact.mail_request_type_brief') }}
@if(! empty($payload['source']))
**{{ __('messages.sales_contact.mail_label_source') }}:** {{ $payload['source'] }}
@endif
@if(! empty($payload['source_cta']))
**{{ __('messages.sales_contact.mail_label_source_cta') }}:** {{ $payload['source_cta'] }}
@endif
**{{ __('messages.sales_contact.mail_label_name') }}:** {{ $payload['name'] ?? '—' }}
**{{ __('messages.sales_contact.mail_label_email') }}:** {{ ($payload['email'] ?? null) ?: '—' }}
**{{ __('messages.sales_contact.mail_label_phone') }}:** {{ $payload['phone'] ?? '—' }}
@if(! empty($payload['company']))
**{{ __('messages.sales_contact.mail_label_company') }}:** {{ $payload['company'] }}
@endif
@if(! empty($payload['subject']))
**{{ __('messages.sales_contact.mail_label_subject') }}:** {{ $payload['subject'] }}
@endif

@if(! empty($payload['message']))
**{{ __('messages.sales_contact.mail_label_message') }}:**

> {!! nl2br(e($payload['message'])) !!}

---
@endif

@unless($isCallback ?? false)
**{{ __('messages.sales_contact.mail_label_attachments') }}:**
@if(count($attachmentsMeta) === 0)
{{ __('messages.sales_contact.mail_no_attachments') }}
@else
@foreach($attachmentsMeta as $attachment)
- {{ $attachment['name'] ?? '—' }} ({{ $attachment['size_human'] ?? '' }})
@endforeach
@endif
@endunless

---

**{{ __('messages.sales_contact.mail_label_meta') }}**

- **{{ __('messages.sales_contact.mail_meta_submitted_at') }}:** {{ $meta['submitted_at'] ?? '—' }}
- **{{ __('messages.sales_contact.mail_meta_ip') }}:** {{ $meta['ip'] ?? '—' }}
- **{{ __('messages.sales_contact.mail_meta_referer') }}:** {{ $meta['referer'] ?? '—' }}
- **{{ __('messages.sales_contact.mail_meta_user_agent') }}:** {{ $meta['user_agent'] ?? '—' }}

{{ __('messages.sales_contact.mail_reply_hint') }}

@endcomponent
