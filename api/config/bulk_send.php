<?php

/*
| Bulk send.
|
| One document to a whole list. Each recipient gets an ordinary submission and
| an ordinary signing chain, so their evidence is identical to somebody sent
| the form by hand.
*/

return [

    /*
    | How long a batch may sit in `sending` before it is treated as abandoned
    | and can be sent again.
    |
    | A process killed outright — OOM, a deploy mid-send, the container going
    | away — leaves the row reading "sending" with no PHP left running to
    | correct it. Without a bound the batch would refuse every retry forever.
    |
    | Retrying is safe at any point because only recipients still marked
    | pending are processed, so nobody receives the document twice. The window
    | only needs to comfortably exceed the longest plausible real send.
    */
    'stale_after_minutes' => (int) env('FORMY_BULK_SEND_STALE_AFTER_MINUTES', 30),

    /*
    | HMAC secret for fill-invite links.
    |
    | Deliberately distinct from the participant signing secret. A fill invite
    | opens a blank form; a signing link opens a prepared document and asks for
    | a signature on it. One must never be replayable as the other, and
    | rotating either must not invalidate the other.
    */
    'invite_secret' => env(
        'FORMY_BULK_SEND_INVITE_SECRET',
        hash('sha256', 'formy-bulk-send-invite:' . ((string) env('APP_KEY', 'app-key-missing')))
    ),

    /*
    | How long a fill invite stays valid.
    |
    | Longer than a signing link's fortnight, because the batches this serves
    | come back slowly: "every participant sends a health declaration before
    | the course starts" is a task people return to over weeks, and an expired
    | link turns a chase-up into a support ticket. Thirty days.
    */
    'invite_token_ttl_seconds' => (int) env('FORMY_BULK_SEND_INVITE_TTL_SECONDS', 2592000),

    /*
    | Floor on how often the same recipient may be chased.
    |
    | Reminders are sender-initiated, so nothing but this stops an anxious
    | owner mailing the same list every few minutes — which costs us the
    | domain reputation, not them.
    */
    'reminder_min_interval_hours' => (int) env('FORMY_BULK_SEND_REMINDER_MIN_INTERVAL_HOURS', 24),

    /*
    | How many due batches one release tick may send.
    |
    | The command runs every minute and each batch sends synchronously, so this
    | bounds how long a single tick can run. A backlog is drained oldest-first
    | across successive ticks rather than in one run that outlives its mutex.
    */
    'release_batch_limit' => (int) env('FORMY_BULK_SEND_RELEASE_BATCH_LIMIT', 200),

    /*
    | How far ahead a batch may be scheduled.
    |
    | Not a technical limit — the row would happily hold a date in 2031 — but a
    | correctness one. A batch is a snapshot of a form, a recipient list and a
    | plan, and the further out it is parked the less likely all three still
    | mean what the sender intended. A year is generous for the real cases
    | (renewals, a yearly consent round) and still short enough to fail loudly.
    */
    'max_schedule_days' => (int) env('FORMY_BULK_SEND_MAX_SCHEDULE_DAYS', 365),

];
