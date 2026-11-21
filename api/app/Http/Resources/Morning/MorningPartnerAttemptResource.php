<?php

namespace App\Http\Resources\Morning;

use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Service\Morning\Partner\MorningPartnerRequestOutcome;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One request for a Morning user's approval, as the owner's screen sees it.
 *
 * Never carries the callback token (only its hash is stored anyway). Once the
 * approval landed, `connection` is the connection it created, so the screen
 * can move from "waiting" to "checking" to "connected" from one poll.
 *
 * @mixin MorningPartnerConnectionAttempt
 */
class MorningPartnerAttemptResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $connection = $this->status === MorningPartnerConnectionAttempt::STATUS_CONSUMED
            ? $this->connection
            : null;

        return [
            'id' => $this->id,
            'status' => $this->displayStatus(),
            'email' => $this->email,
            'environment' => $this->environment,
            'requested_at' => $this->request_sent_at ?? $this->created_at,
            'expires_at' => $this->expires_at,
            // Morning never answered the request, so it may or may not have
            // emailed the owner. The screen says exactly that.
            'delivery_uncertain' => $this->status === MorningPartnerConnectionAttempt::STATUS_PENDING
                && $this->last_error_code === MorningPartnerRequestOutcome::MORNING_UNAVAILABLE->value,
            'callback_overdue' => $this->callback_overdue_at !== null,
            // For a failed request, the MorningPartnerRequestOutcome (or callback
            // refusal) it ended with — the screen maps it to a next step.
            'outcome' => $this->status === MorningPartnerConnectionAttempt::STATUS_FAILED ? $this->failure_reason : null,
            'reconnect_connection_id' => $this->reconnect_connection_id,
            'connection' => $connection !== null && !$connection->trashed()
                ? new MorningConnectionResource($connection)
                : null,
        ];
    }
}
