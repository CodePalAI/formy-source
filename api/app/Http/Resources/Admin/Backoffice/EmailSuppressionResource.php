<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\Email\EmailSuppression;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One suppressed address.
 *
 * `blocks` is resolved server-side rather than left for the client to derive
 * from the scope. The whole point of the screen is that an operator can see at
 * a glance whether this row is the reason a password reset went missing, and a
 * client-side mapping of scope to categories is one more place for that answer
 * to drift out of step with the gate that actually enforces it.
 */
class EmailSuppressionResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'email' => $this->email,
            'scope' => $this->scope,
            'reason' => $this->reason,
            'source' => $this->source,
            'note' => $this->note,
            'blocks' => EmailSuppression::SCOPE_BLOCKS[$this->scope] ?? [$this->scope],
            'email_message_id' => $this->email_message_id,
            'created_by' => $this->whenLoaded('creator', fn () => $this->creator ? [
                'id' => $this->creator->id,
                'name' => $this->creator->name,
                'email' => $this->creator->email,
            ] : null),
            'expires_at' => $this->expires_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
