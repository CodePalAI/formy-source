@use('App\Service\Email\MailMarkdown')
@component('mail::message')

# {{ __('messages.morning.setup_request.mail_heading') }}

{{ __('messages.morning.setup_request.mail_intro', ['app' => $appName]) }}

---

**{{ __('messages.morning.setup_request.mail_label_name') }}:** {!! MailMarkdown::text($requester['name'] ?? '—') !!}
**{{ __('messages.morning.setup_request.mail_label_email') }}:** {!! MailMarkdown::text($requester['email'] ?? '—') !!}
**{{ __('messages.morning.setup_request.mail_label_user_id') }}:** {{ $requester['id'] ?? '—' }}

---

**{{ __('messages.morning.setup_request.mail_label_workspace') }}:** {!! MailMarkdown::text($workspace['name'] ?? '—') !!}
**{{ __('messages.morning.setup_request.mail_label_workspace_id') }}:** {{ $workspace['id'] ?? '—' }}
**{{ __('messages.morning.setup_request.mail_label_plan') }}:** {{ $workspace['plan'] ?? '—' }}
@if(! empty($context['form_title']) || ! empty($context['form_id']))
**{{ __('messages.morning.setup_request.mail_label_form') }}:** {!! MailMarkdown::text($context['form_title'] ?? '—') !!} (#{{ $context['form_id'] ?? '—' }})
@endif
@if(! empty($context['reason']))
**{{ __('messages.morning.setup_request.mail_label_reason') }}:** `{{ $context['reason'] }}`
@endif

---

**{{ __('messages.morning.setup_request.mail_label_meta') }}**

- **{{ __('messages.morning.setup_request.mail_meta_submitted_at') }}:** {{ $context['submitted_at'] ?? '—' }}
- **{{ __('messages.morning.setup_request.mail_meta_ip') }}:** {!! MailMarkdown::text($context['ip'] ?? '—') !!}
- **{{ __('messages.morning.setup_request.mail_meta_user_agent') }}:** {!! MailMarkdown::text($context['user_agent'] ?? '—') !!}

{{ __('messages.morning.setup_request.mail_reply_hint') }}

@endcomponent
