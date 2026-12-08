@use('App\Service\Email\MailMarkdown')
@component('mail::message')

# {{ $heading }}

**{!! MailMarkdown::text($alert->title) !!}**

@if($isAbuse)
Automated detection is confident this is abuse. Nothing was done to the account —
blocking is a manual decision, taken from the admin console.
@elseif($isCritical)
An automated check reached a point that needs an operator. Read the details
below and act from the admin console.
@else
Automated detection wants a human to look at this. No action was taken.
@endif

---

@if($alert->user_id || $alert->user_name || $alert->user_email || ! str_starts_with((string) $alert->type, 'costs.'))
**Account:** {!! MailMarkdown::text($alert->user_name ?: 'Unknown') !!}@if($alert->user_email) ({!! MailMarkdown::text($alert->user_email) !!})@endif
@endif

**Detector:** `{{ $alert->type }}`

@if($alert->target_type)
**Subject:** {{ $alert->target_type }} #{{ $alert->target_id }}
@endif

**Detected at:** {{ optional($alert->created_at)->toDayDateTimeString() }}

@if($alert->reason)
---

**Reason given by the detector:**

> {!! MailMarkdown::htmlBlock(nl2br(MailMarkdown::text($alert->reason))) !!}
@endif

@if(!empty($alert->meta))
---

@foreach($alert->meta as $key => $value)
- **{{ $key }}:** {!! MailMarkdown::text(is_scalar($value) ? $value : json_encode($value)) !!}
@endforeach
@endif

---

@if(is_string($alert->meta['action_url'] ?? null) && str_starts_with($alert->meta['action_url'], 'https://'))
@component('mail::button', ['url' => $alert->meta['action_url']])
{{ $alert->meta['action_label'] ?? 'Open' }}
@endcomponent

@endif
@component('mail::button', ['url' => $alertsUrl])
Open the alerts queue
@endcomponent

@if($userUrl)
The account is at [{{ $userUrl }}]({{ $userUrl }}).
@endif

The alert stays on the queue until somebody acknowledges it, so it will not get
lost if this email does.

@endcomponent
