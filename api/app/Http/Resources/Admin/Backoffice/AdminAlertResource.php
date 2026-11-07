<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Service\Auth\AccountPhone;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One row of the moderation queue.
 *
 * Identity is served from the snapshot columns first and the relation second,
 * for the same reason the audit resource does it: an alert commonly outlives
 * the account it is about, and the deleted account's name and email exist here
 * and nowhere else.
 */
class AdminAlertResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'type' => $this->type,
            'severity' => $this->severity,
            'title' => $this->title,
            'reason' => $this->reason,
            'meta' => $this->meta,
            'user_id' => $this->user_id,
            'user' => $this->userPayload(),
            'target_type' => $this->target_type,
            'target_id' => $this->target_id,
            'acknowledged_at' => optional($this->acknowledged_at)?->toIso8601String(),
            'acknowledged_by' => $this->acknowledged_by,
            'acknowledger' => $this->whenLoaded('acknowledger', fn () => $this->acknowledger ? [
                'id' => $this->acknowledger->id,
                'name' => $this->acknowledger->name,
                'email' => $this->acknowledger->email,
            ] : null),
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    private function userPayload(): ?array
    {
        $user = $this->relationLoaded('user') ? $this->user : null;

        if (!$user && !$this->user_name && !$this->user_email) {
            return null;
        }

        return [
            'id' => $this->user_id,
            'name' => $user?->name ?? $this->user_name,
            'email' => $user?->email ?? $this->user_email,
            ...AccountPhone::fields($user?->phone),
            // The whole point of the queue is deciding whether to block, so the
            // one thing the operator must not have to click through for is
            // whether somebody already did.
            'is_blocked' => $user ? (bool) $user->is_blocked : null,
            'deleted' => $this->user_id !== null && $user === null,
        ];
    }
}
