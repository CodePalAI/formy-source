@use('App\Service\Email\MailMarkdown')
@component('mail::message')

# {{ __('messages.discount_request.mail_heading') }}

{{ __('messages.discount_request.mail_intro') }}

---

- **{{ __('messages.discount_request.mail_label_type') }}:** {{ $typeLabel }}
- **{{ __('messages.discount_request.mail_label_organization') }}:** {!! MailMarkdown::text($discountRequest->organization_name) !!}
@if(! empty($discountRequest->registration_number))
- **{{ __('messages.discount_request.mail_label_registration_number') }}:** {{ $discountRequest->registration_number }}
@endif
@if(! empty($discountRequest->plan_family))
- **{{ __('messages.discount_request.mail_label_plan') }}:** {{ ucfirst($discountRequest->plan_family) }}{{ $discountRequest->plan_interval ? ' · '.$discountRequest->plan_interval : '' }}
@endif
@if(! empty($discountRequest->note))

**{{ __('messages.discount_request.mail_label_note') }}:**

> {!! nl2br(MailMarkdown::text($discountRequest->note)) !!}
@endif

---

**{{ __('messages.discount_request.mail_label_requester') }}**

- **{{ __('messages.discount_request.mail_label_name') }}:** {!! MailMarkdown::text($user?->name ?: '—') !!}
- **{{ __('messages.discount_request.mail_label_email') }}:** {!! MailMarkdown::text($user?->email ?? '—') !!}
- **{{ __('messages.discount_request.mail_label_user_id') }}:** {{ $discountRequest->user_id }}

{{ __('messages.discount_request.mail_no_attachment') }}

@component('mail::button', ['url' => $reviewUrl])
{{ __('messages.discount_request.mail_cta_review') }}
@endcomponent

[{{ __('messages.discount_request.mail_cta_lookup') }}]({{ $lookupUrl }})

@endcomponent
