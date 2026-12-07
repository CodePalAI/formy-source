<?php

namespace App\Http\Resources\Morning;

use App\Models\Morning\MorningDocumentIssuance;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The admin-facing view of one issuance attempt.
 *
 * Everything here is deliberately non-sensitive: no request body, no client
 * contact details, no credentials. The snapshot is already redacted at write
 * time; this resource re-states what is safe rather than trusting that.
 */
class MorningDocumentIssuanceResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'form_integration_id' => $this->form_integration_id,
            'form_submission_id' => $this->form_submission_id,
            'state' => $this->state,
            'attempts' => $this->attempts,
            'environment' => $this->environment,
            'reference' => $this->reference,
            'document_type' => $this->document_type,
            'document_id' => $this->document_id,
            'document_number' => $this->document_number,
            'document_url' => $this->document_url,
            // Tax invoices only: what Morning reported about the Tax
            // Authority allocation number. Never polled for.
            'allocation_number' => $this->allocation_number,
            'tax_authority_initiated' => $this->tax_authority_initiated,
            'tax_authority_last_error' => $this->tax_authority_last_error,
            'client_match' => $this->client_match,
            'error_code' => $this->error_code,
            'error_message' => $this->error_message,
            'review_reason' => $this->review_reason,
            'reviewed_at' => $this->reviewed_at,
            'issued_at' => $this->issued_at,
            'created_at' => $this->created_at,

            // Amounts and flags only — see MorningDocumentPayload::redacted().
            'snapshot' => $this->config_snapshot,

            // The UI must never derive these itself: showing a "retry" button
            // next to an uncertain row is the failure mode this whole
            // integration is built to prevent.
            'can_retry' => $this->isRetryable(),
            'can_reconcile' => $this->state === MorningDocumentIssuance::STATE_UNCERTAIN,
            'needs_review' => $this->needsReview(),
        ];
    }
}
