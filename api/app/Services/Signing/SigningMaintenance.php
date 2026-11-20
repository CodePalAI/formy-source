<?php

namespace App\Services\Signing;

use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Forms\Submissions\SubmissionTargetLock;
use Carbon\CarbonInterface;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

final class SigningMaintenance
{
    public function expireParticipant(int $participantId, CarbonInterface $reference): bool
    {
        return $this->withParticipant($participantId, function (FormSubmission $submission, FormSubmissionParticipant $participant) use ($reference) {
            if (!in_array($participant->status, [
                FormSubmissionParticipant::STATUS_PENDING, FormSubmissionParticipant::STATUS_NOTIFIED,
                FormSubmissionParticipant::STATUS_VIEWED,
            ], true) || $participant->decision !== null || $participant->token_expires_at === null
                || !$participant->token_expires_at->lt($reference) || $participant->revision !== $submission->revision) {
                return false;
            }
            $participant->forceFill([
                'status' => FormSubmissionParticipant::STATUS_EXPIRED,
                'access_token_hash' => null,
            ])->save();
            $stillWaiting = $submission->participants()->where('revision', $submission->revision)
                ->where('routing_order', $submission->current_routing_order)->orderBy('id')->lockForUpdate()->get()
                ->contains(fn (FormSubmissionParticipant $current) => $current->blocksAdvancement() && !$current->isTerminal());
            $cancelled = $submission->routing_status === FormSubmission::ROUTING_IN_PROGRESS && !$stillWaiting
                && SigningFlowService::make()->cancel($submission, FormSubmission::ROUTING_EXPIRED);
            if (!$cancelled) {
                $submission->markRelatedSubmissionChanged();
                $submission->save();
            }

            return true;
        });
    }

    public function remindParticipant(int $participantId, CarbonInterface $threshold, int $maximum): bool
    {
        try {
            return $this->withParticipant($participantId, function (FormSubmission $submission, FormSubmissionParticipant $participant) use ($threshold, $maximum) {
                $lastReminder = $participant->last_reminded_at ?? $participant->invited_at;
                if ($maximum <= 0 || $participant->reminder_count >= $maximum || $lastReminder === null
                    || $lastReminder->gt($threshold) || $participant->decision !== null
                    || !in_array($participant->status, [FormSubmissionParticipant::STATUS_NOTIFIED, FormSubmissionParticipant::STATUS_VIEWED], true)
                    || $submission->routing_status !== FormSubmission::ROUTING_IN_PROGRESS
                    || $submission->revision !== $participant->revision
                    || $submission->current_routing_order !== $participant->routing_order) {
                    return false;
                }
                $participant->forceFill([
                    'access_token_hash' => null,
                    'reminder_count' => $participant->reminder_count + 1,
                    'last_reminded_at' => now(),
                ])->save();
                $participant->forgetRawSigningToken();
                if (SigningNotifier::make()->inviteGroup([$participant], $submission->form) !== 1) {
                    throw new SigningReminderNotSent();
                }

                return true;
            });
        } catch (SigningReminderNotSent) {
            Log::warning('signing.reminder.not_sent', ['participant_id' => $participantId]);

            return false;
        }
    }

    private function withParticipant(int $participantId, Closure $operation): bool
    {
        $hint = FormSubmissionParticipant::query()->select(['id', 'form_submission_id'])->find($participantId);
        if ($hint === null) {
            return false;
        }

        return DB::transaction(function () use ($hint, $participantId, $operation) {
            $submission = SubmissionTargetLock::forId($hint->form_submission_id);
            if ($submission === null) {
                return false;
            }
            $participant = $submission->participants()->whereKey($participantId)->lockForUpdate()->first();
            if ($participant === null) {
                return false;
            }

            return $operation($submission, $participant);
        });
    }
}
