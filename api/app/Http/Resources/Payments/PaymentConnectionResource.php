<?php

namespace App\Http\Resources\Payments;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The only shape a payment connection takes on the wire.
 *
 * Allow-listed, so a new column cannot leak by accident. The API name, its
 * fingerprint and the internal id never appear; the connection is addressed
 * by its public id.
 */
class PaymentConnectionResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->public_id,
            'provider' => $this->provider,
            'label' => $this->label,
            'account_identifier' => $this->account_identifier,
            'environment' => $this->environment,
            'is_test' => $this->isTestEnvironment(),
            'status' => $this->status,
            'accepts_payments' => $this->acceptsNewPayments(),
            'last_checked_at' => $this->last_checked_at,
            'last_error_code' => $this->last_error_code,
            'invalid_since' => $this->invalid_since,
            // Set by the controller where it is known; null means "not counted".
            'forms_count' => $this->getAttribute('forms_count'),
            'created_at' => $this->created_at,
        ];
    }
}
