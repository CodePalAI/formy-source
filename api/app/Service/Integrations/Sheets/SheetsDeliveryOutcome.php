<?php

namespace App\Service\Integrations\Sheets;

use App\Models\Integration\SheetsSubmissionDelivery;

/**
 * What one attempt to append a response's rows produced.
 *
 * The only question this type exists to answer is whether rows may already be
 * in the spreadsheet. Everything else — the message, the counts — is context
 * for a human. Getting that one question wrong in the optimistic direction
 * means offering a retry that duplicates a customer's numbers, so an outcome
 * can only be built through a named constructor that forces the caller to say
 * which side of the write boundary it is on.
 */
final class SheetsDeliveryOutcome
{
    private function __construct(
        public readonly string $state,
        public readonly ?string $errorCode = null,
        public readonly ?string $message = null,
        public readonly ?int $confirmedRows = null,
        public readonly ?string $reviewReason = null,
    ) {
    }

    /** Google accepted the batch and reported the rows it wrote. */
    public static function succeeded(int $confirmedRows): self
    {
        return new self(
            state: SheetsSubmissionDelivery::STATE_SUCCEEDED,
            confirmedRows: $confirmedRows,
        );
    }

    /**
     * A prerequisite is missing and no request went out: the destination is
     * still being prepared, access lapsed, the connection was paused.
     */
    public static function blocked(string $errorCode, ?string $message = null): self
    {
        return new self(
            state: SheetsSubmissionDelivery::STATE_BLOCKED,
            errorCode: $errorCode,
            message: $message,
            reviewReason: $errorCode,
        );
    }

    /**
     * Nothing was written, and that is known rather than assumed. Reserved for
     * refusals that happen before the request could have applied.
     */
    public static function failedSafe(string $errorCode, ?string $message = null): self
    {
        return new self(
            state: SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            errorCode: $errorCode,
            message: $message,
        );
    }

    /**
     * The request may have applied. The default for anything ambiguous —
     * timeouts, dropped connections, unclassified server errors, a crash on
     * the way back.
     */
    public static function uncertain(string $errorCode, ?string $message = null): self
    {
        return new self(
            state: SheetsSubmissionDelivery::STATE_UNCERTAIN,
            errorCode: $errorCode,
            message: $message,
            reviewReason: $errorCode,
        );
    }

    /** The connection no longer wants this response. */
    public static function skipped(string $errorCode): self
    {
        return new self(
            state: SheetsSubmissionDelivery::STATE_SKIPPED,
            errorCode: $errorCode,
        );
    }

    /** The connection, form, or response is gone. */
    public static function cancelled(string $errorCode): self
    {
        return new self(
            state: SheetsSubmissionDelivery::STATE_CANCELLED,
            errorCode: $errorCode,
        );
    }

    /**
     * Whether the frozen answers are still needed.
     *
     * They are kept while another attempt could use them and dropped as soon
     * as one cannot, which is every terminal state plus the ambiguous one —
     * an uncertain delivery is settled by reading the sheet, never by sending
     * the answers again.
     */
    public function releasesPayload(): bool
    {
        return in_array($this->state, [
            SheetsSubmissionDelivery::STATE_SUCCEEDED,
            SheetsSubmissionDelivery::STATE_UNCERTAIN,
            SheetsSubmissionDelivery::STATE_SKIPPED,
            SheetsSubmissionDelivery::STATE_CANCELLED,
        ], true);
    }

    /**
     * @return array<string, mixed>
     */
    public function attributes(): array
    {
        $attributes = [
            'error_code' => $this->errorCode,
            'error_message' => $this->message,
            'review_reason' => $this->reviewReason,
        ];

        if ($this->state === SheetsSubmissionDelivery::STATE_SUCCEEDED) {
            $attributes['confirmed_rows'] = $this->confirmedRows;
            $attributes['delivered_at'] = now();
        }

        return $attributes;
    }
}
