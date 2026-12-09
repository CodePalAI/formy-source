@use('App\Service\Email\MailMarkdown')
@component('mail::message')

# {{ __('messages.integration_request.mail_heading') }}

{{ __('messages.integration_request.mail_intro', ['app' => $appName]) }}

---

**{{ __('messages.integration_request.mail_label_tool') }}:** {!! MailMarkdown::text($payload['tool'] ?? '—') !!}

@if(! empty($payload['details']))
**{{ __('messages.integration_request.mail_label_details') }}:**

> {!! MailMarkdown::htmlBlock(nl2br(MailMarkdown::text($payload['details']))) !!}
@endif

---

**{{ __('messages.integration_request.mail_label_requester') }}**

- **{{ __('messages.integration_request.mail_label_name') }}:** {!! MailMarkdown::text($requester['name'] ?? '—') !!}
- **{{ __('messages.integration_request.mail_label_email') }}:** {!! MailMarkdown::text($requester['email'] ?? '—') !!}
- **{{ __('messages.integration_request.mail_label_user_id') }}:** {{ $requester['id'] ?? '—' }}
@if(! empty($requester['form_id']))
- **{{ __('messages.integration_request.mail_label_form') }}:** {!! MailMarkdown::text($requester['form_title'] ?? '—') !!} (#{{ $requester['form_id'] }})
@endif

---

**{{ __('messages.integration_request.mail_label_meta') }}**

- **{{ __('messages.integration_request.mail_meta_submitted_at') }}:** {{ $meta['submitted_at'] ?? '—' }}
- **{{ __('messages.integration_request.mail_meta_ip') }}:** {!! MailMarkdown::text($meta['ip'] ?? '—') !!}
- **{{ __('messages.integration_request.mail_meta_referer') }}:** {!! MailMarkdown::text($meta['referer'] ?? '—') !!}
- **{{ __('messages.integration_request.mail_meta_user_agent') }}:** {!! MailMarkdown::text($meta['user_agent'] ?? '—') !!}

@if(! empty($requester['email']))
{{ __('messages.integration_request.mail_reply_hint') }}
@endif

@endcomponent
