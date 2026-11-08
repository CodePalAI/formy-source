@component('mail::message')

# {{ __('messages.support_contact.mail_heading') }}

**{{ __('messages.support_contact.reference') }}:** {{ $reference }}

**{{ __('messages.support_contact.topic') }}:** {{ $topic }}

**{{ __('messages.support_contact.email') }}:** {{ $payload['email'] }}

@if(! empty($payload['name']))
**{{ __('messages.support_contact.name') }}:** {{ $payload['name'] }}
@endif

@if(! empty($payload['page']))
**{{ __('messages.support_contact.page') }}:** {{ $payload['page'] }}
@endif

---

<div style="white-space: pre-wrap">{!! nl2br(e($payload['message'])) !!}</div>

---

{{ __('messages.support_contact.reply_hint') }}

@endcomponent
