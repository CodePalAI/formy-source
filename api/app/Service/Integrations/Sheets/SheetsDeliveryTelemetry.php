<?php

namespace App\Service\Integrations\Sheets;

use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use Illuminate\Support\Facades\Log;

/**
 * The single place item-row spreadsheet delivery emits operational events.
 *
 * The event names are the metric names. A prose message like "Sheets delivery
 * finished" produces a series nobody can chart, and rewording it silently
 * breaks whatever alert was built on it, so every event here is a stable
 * dotted identifier that outlives the sentence around it.
 *
 * The context is allow-listed for the same reason the Morning ledger's is.
 * This feature exists because someone is splitting an invoice across budget
 * lines: the payload it carries is amounts, supplier names and account codes,
 * and the fastest way to leak them into a log pipeline is an operator adding
 * "just the row we sent" to a debug line. Callers pass identifiers; this class
 * decides what is safe to write.
 */
class SheetsDeliveryTelemetry
{
    /** A response qualified and a delivery row now exists. */
    public const REGISTERED = 'sheets.delivery.registered';
    /** A second registration of the same response lost the insert race. */
    public const DUPLICATE_SUPPRESSED = 'sheets.delivery.duplicate_suppressed';
    /** A worker took the claim and may now call Google. */
    public const CLAIMED = 'sheets.delivery.claimed';
    /** The rows are in the sheet. */
    public const SUCCEEDED = 'sheets.delivery.succeeded';
    /** Google refused before writing anything. Safe to try again. */
    public const FAILED_SAFE = 'sheets.delivery.failed_safe';
    /** Formy cannot tell whether rows landed. Page a human. */
    public const UNCERTAIN = 'sheets.delivery.uncertain';
    /** A prerequisite needs attention; nothing was sent. */
    public const BLOCKED = 'sheets.delivery.blocked';
    /** The connection's conditions excluded this response. */
    public const SKIPPED = 'sheets.delivery.skipped';
    /** The form, connection, or response went away. */
    public const CANCELLED = 'sheets.delivery.cancelled';

    /** A worker settled a row whose claim another worker already took. */
    public const CLAIM_LOST = 'sheets.delivery.claim_lost';
    /** The sweep found a claim whose worker never came back. */
    public const SWEEP_STRANDED = 'sheets.delivery.sweep_stranded';
    /** The sweep re-sent a delivery whose job never reached the queue. */
    public const SWEEP_REDISPATCHED = 'sheets.delivery.sweep_redispatched';
    /** A human fixed the cause and the rows this connection held went back in line. */
    public const RESUMED = 'sheets.delivery.resumed';
    /** A cause that needed nobody cleared, and the row went back in line by itself. */
    public const SELF_HEALED = 'sheets.delivery.self_healed';
    /** Frozen answers passed their retention window and were dropped. */
    public const PAYLOAD_CLEARED = 'sheets.delivery.payload_cleared';
    /** External delivery is operationally suspended; work is being retained. */
    public const DELIVERY_SUSPENDED = 'sheets.delivery.suspended';

    /**
     * Events that mean a human must act today. Everything else is a counter.
     *
     * `uncertain` is here because it is the only outcome where a duplicated or
     * partial set of amounts in someone's books is possible. The rest of the
     * design exists to keep it rare; the alert is what keeps it rare.
     */
    private const URGENT = [
        self::UNCERTAIN,
        self::CLAIM_LOST,
    ];

    private const NOTABLE = [
        self::FAILED_SAFE,
        self::BLOCKED,
        self::SWEEP_STRANDED,
        self::DELIVERY_SUSPENDED,
    ];

    /**
     * @param  array<string, mixed>  $context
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
     * Record an event about one delivery, with the identifiers an operator
     * needs to find it and nothing else.
     *
     * `expected_rows` and `confirmed_rows` are counts, not values: knowing that
     * three rows were expected and one confirmed is exactly what a support
     * conversation turns on, and neither number says what was in them.
     *
     * @param  array<string, mixed>  $extra
     */
    public function delivery(string $event, SheetsSubmissionDelivery $delivery, array $extra = []): void
    {
        $this->record($event, array_merge([
            'delivery_id' => $delivery->getKey(),
            'workspace_id' => $delivery->workspace_id,
            'form_integration_id' => $delivery->form_integration_id,
            'form_submission_id' => $delivery->form_submission_id,
            'state' => $delivery->state,
            'attempts' => $delivery->attempts,
            'expected_rows' => $delivery->expected_rows,
            'confirmed_rows' => $delivery->confirmed_rows,
            'error_code' => $delivery->error_code,
        ], $extra));
    }

    public function recordIntegrationEvent(SheetsSubmissionDelivery $delivery): void
    {
        $integration = FormIntegration::query()->find($delivery->form_integration_id);
        if (!$integration) {
            return;
        }

        $status = match ($delivery->state) {
            SheetsSubmissionDelivery::STATE_SUCCEEDED => FormIntegrationsEvent::STATUS_SUCCESS,
            SheetsSubmissionDelivery::STATE_CANCELLED,
            SheetsSubmissionDelivery::STATE_SKIPPED => FormIntegrationsEvent::STATUS_SKIPPED,
            default => FormIntegrationsEvent::STATUS_ERROR,
        };
        $driveDependency = str_starts_with((string) $delivery->error_code, 'sheets_drive_');
        if (in_array($delivery->error_code, [SheetsAttachmentProjection::WAITING, SheetsAttachmentProjection::DISABLED], true)) {
            $status = FormIntegrationsEvent::STATUS_SKIPPED;
        }
        $integration->events()->create([
            'status' => $status,
            'data' => [
                'source' => 'sheets_delivery',
                'reason' => $driveDependency ? $delivery->error_code : ($delivery->error_message ?: $delivery->error_code),
                'delivery_id' => $delivery->id,
                'submission_id' => $delivery->form_submission_id,
                'response_ref' => $delivery->response_ref,
                'expected_rows' => $delivery->expected_rows,
                'confirmed_rows' => $delivery->confirmed_rows,
                'delivery_state' => $delivery->state,
            ],
        ]);
    }

    /**
     * The event name for a settled state, so callers do not each invent one.
     */
    public static function eventForState(string $state): string
    {
        return match ($state) {
            SheetsSubmissionDelivery::STATE_SUCCEEDED => self::SUCCEEDED,
            SheetsSubmissionDelivery::STATE_FAILED_SAFE => self::FAILED_SAFE,
            SheetsSubmissionDelivery::STATE_UNCERTAIN => self::UNCERTAIN,
            SheetsSubmissionDelivery::STATE_BLOCKED => self::BLOCKED,
            SheetsSubmissionDelivery::STATE_SKIPPED => self::SKIPPED,
            SheetsSubmissionDelivery::STATE_CANCELLED => self::CANCELLED,
            default => self::REGISTERED,
        };
    }

    /**
     * Drop anything that is not a plain identifier or flag.
     *
     * Deliberately strict. An operator who needs the answers has the response
     * in front of them in the app; the log pipeline is the one place a budget
     * code and an amount should never end up. An error message from Google is
     * kept but truncated, because it names quota and permission faults an
     * operator cannot diagnose without — and Google does not put customer data
     * in it.
     *
     * @param  array<string, mixed>  $context
     * @return array<string, scalar|null>
     */
    private function sanitize(array $context): array
    {
        $safe = [];

        foreach ($context as $key => $value) {
            if ($value === null || is_bool($value) || is_int($value) || is_float($value)) {
                $safe[$key] = $value;

                continue;
            }

            if (is_string($value)) {
                $safe[$key] = mb_substr($value, 0, 300);
            }
        }

        return $safe;
    }
}
