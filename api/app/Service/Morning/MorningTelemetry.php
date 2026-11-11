<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningDocumentIssuance;
use Illuminate\Support\Facades\Log;

/**
 * The single place Morning emits operational events.
 *
 * Two things make this worth its own class rather than scattered Log calls.
 *
 * First, the event names are the metric names. Anything that ships logs to a
 * metrics backend counts by the message string, so a prose message like
 * "Morning document issued" produces a series nobody can chart, and one
 * reworded message silently breaks the alert built on it. Every event here is
 * a stable dotted identifier.
 *
 * Second, the context is allow-listed. A fiscal integration handles names,
 * emails and amounts, and the fastest way to leak them is an operator adding
 * "just the payload" to a debug line. Callers pass identifiers; this class
 * decides what is safe to write.
 */
class MorningTelemetry
{
    /** A submission qualified and a ledger row now exists. */
    public const CANDIDATE = 'morning.issuance.candidate';
    /** The row was skipped because saved logic did not match. */
    public const SKIPPED_LOGIC = 'morning.issuance.skipped_logic';
    /** Entitlement is gone; the submission was recorded but not issued. */
    public const SKIPPED_PLAN = 'morning.issuance.skipped_plan';
    /** A second delivery of the same submission lost the insert race. */
    public const DUPLICATE_SUPPRESSED = 'morning.issuance.duplicate_suppressed';
    /** A document exists at the provider. */
    public const ISSUED = 'morning.issuance.issued';
    /** Nothing was created, and it is safe to try again after a fix. */
    public const FAILED_SAFE = 'morning.issuance.failed_safe';
    /** Formy does not know whether a document exists. Page a human. */
    public const UNCERTAIN = 'morning.issuance.uncertain';
    /** Issued, but something about it needs an admin's eyes. */
    public const REVIEW_REQUIRED = 'morning.issuance.review_required';

    public const RECONCILE_RESOLVED = 'morning.reconcile.resolved';
    public const RECONCILE_INCONCLUSIVE = 'morning.reconcile.inconclusive';
    public const RECONCILE_LINKED = 'morning.reconcile.linked';

    public const CLIENT_CREATED = 'morning.client.created';
    public const CLIENT_ENRICHED = 'morning.client.enriched';
    public const CLIENT_AMBIGUOUS = 'morning.client.ambiguous';

    public const CONNECTION_VERIFIED = 'morning.connection.verified';
    public const CONNECTION_INVALID = 'morning.connection.invalid';

    /*
    | Connecting by approval (Morning Partners API). See the runbook's alert
    | table for what each one asks of an operator.
    */
    public const PARTNER_REQUEST_SENT = 'morning.partner.request_sent';
    /** Morning refused a request for a reason the customer can fix. */
    public const PARTNER_REQUEST_REJECTED = 'morning.partner.request_rejected';
    /** Formy's daily partner-connection quota at Morning is spent (3007). */
    public const PARTNER_QUOTA_EXHAUSTED = 'morning.partner.quota_exhausted';
    /** Two thirds of the day's partner-connection quota is spent; also sent to Sentry. */
    public const PARTNER_QUOTA_NEARING = 'morning.partner.quota_nearing';
    /** "מסמך לדוגמה" failed for a connection: Morning refused or did not answer a made-up preview. */
    public const PARTNER_SAMPLE_FAILED = 'morning.partner.sample_failed';
    /** Morning answered 403: Formy's partner account is not active. */
    public const PARTNER_ACCOUNT_INACTIVE = 'morning.partner.account_inactive';
    /** A partner code is missing or rejected, or the callback URL is unusable. */
    public const PARTNER_MISCONFIGURED = 'morning.partner.misconfigured';
    public const PARTNER_ATTEMPT_CANCELLED = 'morning.partner.attempt_cancelled';
    public const PARTNER_CALLBACK_ACCEPTED = 'morning.partner.callback_accepted';
    public const PARTNER_CALLBACK_REPLAYED = 'morning.partner.callback_replayed';
    /** One approval delivered a second key (possibly a second business). */
    public const PARTNER_CALLBACK_ADDITIONAL_KEY = 'morning.partner.callback_additional_key';
    /** Unknown token or an unreadable body. Nothing was stored. */
    public const PARTNER_CALLBACK_REJECTED = 'morning.partner.callback_rejected';
    /** A callback for a real request carried a missing or wrong signature. */
    public const PARTNER_CALLBACK_SIGNATURE_INVALID = 'morning.partner.callback_signature_invalid';
    /** A signed callback named a different Morning user or email than asked. */
    public const PARTNER_CALLBACK_IDENTITY_MISMATCH = 'morning.partner.callback_identity_mismatch';
    /** An approval arrived for a cancelled or expired request; the key was dropped. */
    public const PARTNER_CALLBACK_LATE_DISCARDED = 'morning.partner.callback_late_discarded';
    public const PARTNER_VERIFICATION_FAILED = 'morning.partner.verification_failed';
    public const PARTNER_CONNECTED = 'morning.partner.connected';
    public const PARTNER_DISCONNECTED = 'morning.partner.disconnected';
    /** Handling an approval callback threw; Morning got a 5xx. */
    public const PARTNER_CALLBACK_FAILED = 'morning.partner.callback_failed';
    /** Morning confirmed it removed a user's connection to Formy. */
    public const PARTNER_PROVIDER_DISCONNECTED = 'morning.partner.provider_disconnected';
    /** Formy could not get Morning to remove a connection after retrying. */
    public const PARTNER_PROVIDER_DISCONNECT_FAILED = 'morning.partner.provider_disconnect_failed';
    /** Morning's connected-users list disagrees with a connection that still works. */
    public const PARTNER_RECONCILE_LIST_MISMATCH = 'morning.partner.reconcile_list_mismatch';
    public const PARTNER_RECONCILE_SUMMARY = 'morning.partner.reconcile_summary';
    public const PARTNER_FORMS_MOVED = 'morning.partner.forms_moved';
    /** A reconnect approval replaced the credentials of the same business. */
    public const PARTNER_RECONNECTED_IN_PLACE = 'morning.partner.reconnected_in_place';
    /** Morning lists an approved user, but Formy has not received their callback. */
    public const PARTNER_CALLBACK_OVERDUE = 'morning.partner.callback_overdue';
    /**
     * Someone asked for a Morning email that another workspace is already
     * waiting on. Usually one owner with two workspaces; possibly someone
     * fishing for an approval that is not theirs.
     */
    public const PARTNER_REQUESTED_ELSEWHERE = 'morning.partner.requested_elsewhere';
    /** A request not sent: a connection for that Morning address still holds a working key. */
    public const PARTNER_ALREADY_CONNECTED = 'morning.partner.already_connected';
    /** A removal at Morning held back while an approval email for that address is still out. */
    public const PARTNER_PROVIDER_DISCONNECT_DEFERRED = 'morning.partner.provider_disconnect_deferred';
    /** A code went to a Morning email that is not the requester's own verified login. */
    public const PARTNER_EMAIL_CODE_SENT = 'morning.partner.email_code_sent';
    /** A wrong ownership code was entered. */
    public const PARTNER_EMAIL_CODE_REJECTED = 'morning.partner.email_code_rejected';
    /** Ownership codes hit a send limit (per requester, workspace or address). */
    public const PARTNER_EMAIL_CODE_THROTTLED = 'morning.partner.email_code_throttled';

    public const PREVIEW_FAILED = 'morning.preview.failed';
    public const REPROCESS_REQUESTED = 'morning.reprocess.requested';
    public const PLAN_PAUSED = 'morning.plan.paused';
    public const LEDGER_PURGED = 'morning.ledger.purged';
    /** Every member left the workspace; its issuance history is now unreachable. */
    public const LEDGER_ABANDONED = 'morning.ledger.abandoned';

    /**
     * Events that mean a human must act today. Everything else is a counter.
     *
     * `uncertain` is here because it is the only outcome where a duplicate tax
     * document is possible; the rest of the design exists to keep it rare, and
     * an alert is what makes it stay rare.
     */
    private const URGENT = [
        self::UNCERTAIN,
        self::RECONCILE_INCONCLUSIVE,
        self::CONNECTION_INVALID,
        self::LEDGER_PURGED,
        // A spent quota, an inactive partner account or a missing or wrong
        // partner code stop *every* customer from connecting, and a bad
        // signature on a real request is either that same misconfiguration or
        // someone forging callbacks.
        self::PARTNER_QUOTA_EXHAUSTED,
        self::PARTNER_ACCOUNT_INACTIVE,
        self::PARTNER_MISCONFIGURED,
        self::PARTNER_CALLBACK_SIGNATURE_INVALID,
        self::PARTNER_CALLBACK_IDENTITY_MISMATCH,
        self::PARTNER_CALLBACK_FAILED,
        // Each of these is a connection that did not come up: an approval
        // whose callback never landed, a key that could not be checked, or a
        // sample Morning would not render. Errors, so Sentry sees the first
        // production connections fail rather than a log line nobody reads.
        self::PARTNER_CALLBACK_OVERDUE,
        self::PARTNER_VERIFICATION_FAILED,
        self::PARTNER_SAMPLE_FAILED,
    ];

    private const NOTABLE = [
        self::FAILED_SAFE,
        self::REVIEW_REQUIRED,
        self::CLIENT_AMBIGUOUS,
        self::PREVIEW_FAILED,
        self::PLAN_PAUSED,
        self::LEDGER_ABANDONED,
        self::PARTNER_CALLBACK_REJECTED,
        self::PARTNER_CALLBACK_LATE_DISCARDED,
        self::PARTNER_CALLBACK_ADDITIONAL_KEY,
        self::PARTNER_PROVIDER_DISCONNECT_FAILED,
        self::PARTNER_RECONCILE_LIST_MISMATCH,
        self::PARTNER_REQUESTED_ELSEWHERE,
        self::PARTNER_EMAIL_CODE_THROTTLED,
        self::PARTNER_QUOTA_NEARING,
    ];

    /**
     * @param array<string, scalar|null> $context
     */
    public function record(string $event, array $context = []): void
    {
        $payload = ['event' => $event] + $this->sanitize($context);

        if (in_array($event, self::URGENT, true)) {
            Log::error($event, $payload);

            return;
        }

        if (in_array($event, self::NOTABLE, true)) {
            Log::warning($event, $payload);

            return;
        }

        Log::info($event, $payload);
    }

    /**
     * Record an event about one ledger row, with the identifiers an operator
     * needs to find it and nothing else.
     *
     * @param array<string, scalar|null> $extra
     */
    public function issuance(string $event, MorningDocumentIssuance $issuance, array $extra = []): void
    {
        $this->record($event, array_merge([
            'issuance_id' => $issuance->id,
            'workspace_id' => $issuance->workspace_id,
            'form_integration_id' => $issuance->form_integration_id,
            'environment' => $issuance->environment,
            'document_type' => $issuance->document_type,
            'reference' => $issuance->reference,
            'attempts' => $issuance->attempts,
        ], $extra));
    }

    /**
     * Drop anything that is not a plain identifier or flag.
     *
     * Deliberately strict: an operator who needs the customer's data has the
     * submission in front of them, and the log pipeline is the one place that
     * data should never end up.
     *
     * @param array<string, mixed> $context
     * @return array<string, scalar|null>
     */
    private function sanitize(array $context): array
    {
        $safe = [];

        foreach ($context as $key => $value) {
            if ($value === null || is_scalar($value)) {
                $safe[$key] = is_string($value) ? mb_substr($value, 0, 500) : $value;
            }
        }

        return $safe;
    }
}
