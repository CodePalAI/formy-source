<?php

/*
| Multi-signer signing flow configuration.
|
| Covers the participant round-trip: the link a manager receives, how long it
| stays valid, how often they are chased, and the caps that stop a public form
| from being turned into an email relay.
|
| Participant links retain their APP_KEY-derived default. Evidence writes
| require their own explicitly provisioned key; old evidence remains readable.
*/

return [

    // HMAC secret for participant signing links. Deliberately distinct from
    // the signer-identity secret: rotating one must not invalidate the other,
    // and an identity token must never be replayable as a signing link.
    'participant_signing_secret' => env(
        'FORMY_SIGNING_PARTICIPANT_SECRET',
        hash('sha256', 'formy-signing-participant:' . ((string) env('APP_KEY', 'app-key-missing')))
    ),

    // At least 32 random bytes: raw text or canonical base64:<encoded bytes>.
    // No APP_KEY fallback for new evidence. Validation happens on writes so
    // missing configuration cannot make legacy evidence unreadable.
    'evidence_secret' => env('FORMY_SIGNING_EVIDENCE_SECRET'),

    // Read-only rotation keyring. Retain old keys for the evidence's lifetime.
    // Before rotating APP_KEY, also retain the historical evidence derivation
    // (SHA-256 of "formy-signing-evidence:" plus the old literal APP_KEY).
    'evidence_previous_secrets' => array_values(array_filter(
        array_map('trim', explode(',', (string) env('FORMY_SIGNING_EVIDENCE_PREVIOUS_SECRETS', ''))),
        static fn (string $secret): bool => $secret !== ''
    )),

    // How long a signing link stays valid. Two weeks by default — long enough
    // to survive a manager's holiday, short enough that a forwarded link does
    // not stay live indefinitely. Overridable per step.
    'participant_token_ttl_seconds' => (int) env('FORMY_SIGNING_PARTICIPANT_TOKEN_TTL_SECONDS', 1209600),

    // Reminder cadence for a participant who has not acted.
    'reminders' => [
        'after_hours' => (int) env('FORMY_SIGNING_REMINDER_AFTER_HOURS', 72),
        // Chasing someone more than this reads as harassment and trains them
        // to filter us. After the cap the owner is told instead.
        'max_per_participant' => (int) env('FORMY_SIGNING_REMINDER_MAX', 3),
    ],

    // How many times a flow may be sent back for changes before it can only be
    // completed or cancelled. Without a cap, two parties can ping-pong a
    // document forever and every pass mints fresh links.
    'max_revision_cycles' => (int) env('FORMY_SIGNING_MAX_REVISION_CYCLES', 3),

    // Route throttles for the public participant endpoints.
    'throttle' => [
        'per_token_per_minute' => (int) env('FORMY_SIGNING_THROTTLE_PER_TOKEN', 30),
        'per_ip_per_minute' => (int) env('FORMY_SIGNING_THROTTLE_PER_IP', 10),
        // Owner-side controls: remind, resume, cancel, reassign, archive.
        'manage_per_minute' => (int) env('FORMY_SIGNING_THROTTLE_MANAGE', 20),
    ],

    /*
    | Abuse controls.
    |
    | A public form plus a participant address is an open relay sending from
    | our domain and our IP reputation. The damage from abuse lands on us, not
    | on the workspace that caused it, so these caps are independent of plan
    | limits and are not something a customer can buy their way out of.
    */
    'abuse' => [
        'max_invitations_per_workspace_per_hour' => (int) env('FORMY_SIGNING_MAX_INVITES_PER_HOUR', 200),
        // The manual "send reminder" button mails somebody who is not our
        // customer. Without a cooldown it can be clicked as fast as the page
        // allows, which reads as harassment to them and as spam to their
        // provider.
        'remind_cooldown_minutes' => (int) env('FORMY_SIGNING_REMIND_COOLDOWN_MINUTES', 15),
    ],

    // Protected-evidence retention lives in config/evidence.php under retention.

];
