<?php

namespace App\Service\Email\Recovery;

use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Support\Carbon;

/**
 * Where one person actually is, right now, read from their account rather than
 * from what we believed when a run was scheduled.
 *
 * The distinction matters: a run enrolled on Tuesday can arrive at its send
 * step on Thursday, by which time the person may have done the thing it was
 * about to nag them for. Every decision re-reads this, so the last word on
 * "are they still stuck" is the database and not the run's own memory.
 */
class RecoveryState
{
    public function __construct(
        public readonly User $user,
        public readonly RecoveryStage $stage,
        /** When this stage began — what the delay is measured from. */
        public readonly ?Carbon $stageSince,
        /** The form the message is about, when the stage has one. */
        public readonly ?Form $form = null,
        public readonly int $formCount = 0,
        public readonly int $completedResponses = 0,
    ) {
    }

    public function purpose(): ?RecoveryPurpose
    {
        return $this->stage->purpose();
    }

    /**
     * Has the stage's waiting period elapsed?
     */
    public function isDue(RecoveryPolicy $policy, ?Carbon $now = null): bool
    {
        $eligibleAt = $this->eligibleAt($policy);

        if ($eligibleAt === null) {
            return false;
        }

        return $eligibleAt->lessThanOrEqualTo($now ?? now());
    }

    public function eligibleAt(RecoveryPolicy $policy): ?Carbon
    {
        if ($this->stageSince === null || $this->stage->isComplete()) {
            return null;
        }

        return $this->stageSince->copy()->addMinutes($policy->initialDelayFor($this->stage));
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'stage' => $this->stage->value,
            'stage_label' => $this->stage->label(),
            'stage_since' => $this->stageSince?->toIso8601String(),
            'purpose' => $this->purpose()?->value,
            'form_id' => $this->form?->id,
            'form_title' => $this->form?->title,
            'form_count' => $this->formCount,
            'completed_responses' => $this->completedResponses,
        ];
    }
}
