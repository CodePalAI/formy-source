<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Exceptions\FormRevisionException;
use App\Jobs\Signing\PublishSigningReminder;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\SigningReminderPublication;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Workspace;
use App\Service\Email\TemplateSendOutcome;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Observability\FailOpenReporter;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\MessagingCreditReceipt;
use App\Service\Plans\PlanUsageCounter;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\MessageResult;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

final class SigningReminderPublisher
{
    public const CLAIM_SECONDS = 300;
    public const ATTEMPT_GRACE_SECONDS = 900;
    public const MAX_MAINTENANCE_BATCH = 100;

    /** @param list<string> $publicationUuids */
    public function afterPreparation(array $publicationUuids): void
    {
        SubmissionFileStripes::assertEntry();
        foreach ($publicationUuids as $uuid) {
            try {
                $publication = $this->find($uuid);
                if ($publication->channel === FormSigningStep::CHANNEL_EMAIL) {
                    PublishSigningReminder::dispatch($uuid);
                } else {
                    $this->publish($uuid);
                }
            } catch (Throwable) {
                self::report($uuid, 'publication_wake_up_failed');
            }
        }
    }

    public function publish(string $publicationUuid): SigningReminderPublicationOutcome
    {
        SubmissionFileStripes::assertEntry();
        $publication = $this->find($publicationUuid);
        if (in_array($publication->state, [
            SigningReminderPublication::ATTEMPT_STARTED, SigningReminderPublication::UNKNOWN,
        ], true)) {
            return $this->reconcile($publication);
        }
        if (in_array($publication->state, SigningReminderPublication::TERMINAL, true)) {
            return $this->outcome($publication);
        }
        try {
            $claimed = app(NativeEntitlementRoots::class)->run(
                SigningReminderAuthority::readSet($publication),
                [$publication->actor_id],
                function (NativeEntitlementScope $scope) use ($publicationUuid): SigningReminderPublication {
                    $current = $this->find($publicationUuid);
                    SigningReminderAuthority::locked($current, $scope);
                    $current = SigningReminderPublication::whereKey($current->id)->lockForUpdate()->firstOrFail();
                    if ($current->state !== SigningReminderPublication::PENDING
                        && ($current->state !== SigningReminderPublication::CLAIMED
                            || $current->claim_expires_at?->gt(now()) === true)) {
                        return $current;
                    }
                    $current->forceFill([
                        'state' => SigningReminderPublication::CLAIMED,
                        'claim_token' => (string) Str::uuid(),
                        'claimed_at' => now(),
                        'claim_expires_at' => now()->addSeconds(self::CLAIM_SECONDS),
                    ])->save();

                    return $current;
                },
            );
            if ($claimed->state !== SigningReminderPublication::CLAIMED
                || !$claimed->wasChanged('claim_token')) {
                return $this->outcome($claimed);
            }
            $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
            if (!$attempt->admit()) {
                return $this->outcome($this->find($publicationUuid));
            }
        } catch (SigningReminderRevoked $exception) {
            if ($exception->reason === 'claim_lost') {
                return $this->outcome($this->find($publicationUuid));
            }

            return $this->retireUnstarted($publicationUuid, $exception->reason);
        } catch (AuthorizationException|ModelNotFoundException $exception) {
            return $this->retireUnstarted($publicationUuid, 'authority_changed');
        } catch (FormRevisionException $exception) {
            if ($exception->errorCode !== 'form_revision_conflict') {
                throw $exception;
            }

            return $this->retireUnstarted($publicationUuid, 'target_changed');
        } catch (EntitlementException $exception) {
            if (!in_array($exception->failure, [
                EntitlementFailure::HistoryChanged, EntitlementFailure::PrefixChanged, EntitlementFailure::Expired,
            ], true)) {
                throw $exception;
            }

            return $this->retireUnstarted($publicationUuid, 'authority_changed');
        }

        // No post-admission exception is an authorization conflict or a retry permit.
        SubmissionFileStripes::assertEntry();
        if ($claimed->channel === FormSigningStep::CHANNEL_EMAIL) {
            $email = $attempt->sendEmail();
            return $this->settle($attempt->publication(), $this->emailOutcome($email));
        }
        $result = $attempt->dispatcher()->sendSigningReminderAttempt($attempt);
        $result = $this->phoneEvidence($attempt->publication(), $result);

        return $this->settle($attempt->publication(), [
            ...$attempt->phoneAudit($result),
            'state' => $this->phoneState($result),
        ]);
    }

    private function retireUnstarted(string $uuid, string $reason): SigningReminderPublicationOutcome
    {
        SubmissionFileStripes::assertEntry();

        return DB::transaction(function () use ($uuid, $reason): SigningReminderPublicationOutcome {
            $current = SigningReminderPublication::where('uuid', $uuid)->lockForUpdate()->firstOrFail();
            if (in_array($current->state, [
                SigningReminderPublication::PENDING, SigningReminderPublication::CLAIMED,
            ], true)) {
                $current->forceFill([
                    'state' => $reason === 'expired' ? SigningReminderPublication::EXPIRED : SigningReminderPublication::CANCELLED,
                    'outcome' => ['reason' => $reason],
                    'envelope' => null,
                    'completed_at' => now(),
                ])->save();
            }

            return $this->outcome($current);
        });
    }

    private function reconcile(SigningReminderPublication $publication): SigningReminderPublicationOutcome
    {
        SubmissionFileStripes::assertEntry();
        if ($publication->channel === FormSigningStep::CHANNEL_EMAIL) {
            $evidence = SigningReminderAttempt::emailEvidence(
                $publication->email_message_id === null ? null : EmailMessage::find($publication->email_message_id),
                'mail_transport_unconfirmed',
            );
            $outcome = $this->emailOutcome($evidence);
        } else {
            $evidence = $this->phoneEvidence($publication);
            $outcome = [
                ...$evidence->toAudit(),
                'channel' => $publication->channel,
                'fell_back_to_email' => !$evidence->accepted,
                'state' => $this->phoneState($evidence),
            ];
        }
        if ($outcome['state'] === SigningReminderPublication::UNKNOWN
            && $publication->state === SigningReminderPublication::ATTEMPT_STARTED
            && $publication->attempt_started_at?->gt(now()->subSeconds(self::ATTEMPT_GRACE_SECONDS)) === true) {
            return $this->outcome($publication);
        }

        return $this->settle($publication, $outcome);
    }

    private function phoneEvidence(
        SigningReminderPublication $publication,
        ?MessageResult $observed = null,
    ): MessageResult {
        $delivery = $publication->messaging_delivery_uuid === null ? null
            : MessagingDelivery::where('uuid', $publication->messaging_delivery_uuid)->first();
        if ($delivery === null) {
            return $observed ?? MessageResult::unknown($publication->provider, 'provider_outcome_unknown');
        }
        $delivery = app(DeliveryLedger::class)->reconcile($delivery);
        if ($delivery->provider !== $publication->provider || $delivery->channel !== $publication->channel) {
            throw new RuntimeException('Reminder delivery evidence does not match its admitted channel.');
        }
        if ($delivery->accepted_at !== null || $delivery->sent_at !== null
            || $delivery->delivered_at !== null || $delivery->read_at !== null) {
            return MessageResult::accepted($delivery->provider, (string) $delivery->provider_message_id)
                ->withDeliveryId($delivery->uuid);
        }
        if ($observed?->accepted) {
            return $observed;
        }
        if ($delivery->failed_at !== null) {
            return MessageResult::unknown($delivery->provider, 'asynchronous_failure_unconfirmed')
                ->withDeliveryId($delivery->uuid);
        }
        if (in_array($delivery->result_status, ['failed', 'unavailable'], true)) {
            return MessageResult::failed($delivery->provider, $delivery->error_code, 'The provider refused the reminder request.')
                ->withDeliveryId($delivery->uuid);
        }

        return $observed ?? MessageResult::unknown($delivery->provider, 'provider_outcome_unknown')
            ->withDeliveryId($delivery->uuid);
    }

    private function emailOutcome(TemplateSendOutcome $outcome): array
    {
        return [
            'state' => match ($outcome->outcome) {
                TemplateSendOutcome::ACCEPTED => SigningReminderPublication::ACCEPTED,
                TemplateSendOutcome::REFUSED => SigningReminderPublication::REFUSED,
                default => SigningReminderPublication::UNKNOWN,
            },
            'channel' => FormSigningStep::CHANNEL_EMAIL,
            'reason' => $outcome->reason,
        ];
    }

    private function phoneState(MessageResult $result): string
    {
        return $result->accepted ? SigningReminderPublication::ACCEPTED
            : ($result->status === 'unknown' ? SigningReminderPublication::UNKNOWN : SigningReminderPublication::REFUSED);
    }

    private function settle(SigningReminderPublication $publication, array $outcome): SigningReminderPublicationOutcome
    {
        SubmissionFileStripes::assertEntry();

        return DB::transaction(function () use ($publication, $outcome): SigningReminderPublicationOutcome {
            // Historical evidence/refunds are not a new send authorization.
            // Keep the same parent-before-attempt order as rooted admission.
            Workspace::whereKey($publication->workspace_id)->lockForUpdate()->first();
            $form = Form::withTrashed()->whereKey($publication->form_id)
                ->where('workspace_id', $publication->workspace_id)->lockForUpdate()->first();
            $submission = $form?->submissions()->whereKey($publication->submission_id)->lockForUpdate()->first();
            $participant = $submission?->participants()->whereKey($publication->participant_id)->lockForUpdate()->first();
            $current = SigningReminderPublication::whereKey($publication->id)->lockForUpdate()->firstOrFail();
            if (!in_array($current->state, [
                SigningReminderPublication::ATTEMPT_STARTED, SigningReminderPublication::UNKNOWN,
            ], true)) {
                return $this->outcome($current);
            }
            if ($outcome['state'] === SigningReminderPublication::REFUSED) {
                $this->refundOriginalCharge($current);
            }
            if ($current->state !== $outcome['state']) {
                $current->forceFill([
                    'state' => $outcome['state'],
                    'outcome' => $outcome,
                    'envelope' => null,
                    'completed_at' => now(),
                ])->save();
                if ($current->channel !== FormSigningStep::CHANNEL_EMAIL
                    && $participant !== null && $participant->decision === null
                    && hash_equals($current->recipient_binding, SigningReminderSnapshot::participantBinding($participant))) {
                    $audit = $outcome;
                    unset($audit['state']);
                    if (!$participant->forceFill([
                        'meta' => array_merge((array) $participant->meta, ['delivery' => $audit]),
                    ])->save()) {
                        throw new RuntimeException('Reminder delivery audit save was cancelled.');
                    }
                }
            } else {
                $current->touch();
            }

            return $this->outcome($current);
        });
    }

    private function refundOriginalCharge(SigningReminderPublication $publication): void
    {
        $receipt = $publication->creditReceipt();
        if ($receipt === null || !$receipt->charged || $publication->credit_refunded_at !== null) {
            return;
        }
        if ($receipt->workspaceId !== $publication->workspace_id) {
            throw new RuntimeException('Reminder credit origin does not match its attempt.');
        }
        if ($receipt->status === MessagingCreditReceipt::CONTRACT) {
            // Charged to an enterprise contract's pool: given back there.
            app(EnterpriseMessagingQuota::class)->refund((string) $receipt->ledgerKey, 'reminder_not_sent');
            $publication->credit_refunded_at = now();

            return;
        }
        $counter = DB::table('plan_usage_counters')
            ->where('scope_type', PlanUsageCounter::SCOPE_WORKSPACE)
            ->where('scope_id', $receipt->workspaceId)
            ->where('metric', PlanUsageCounter::METRIC_MESSAGING_CREDITS)
            ->where('period', $receipt->period)->lockForUpdate()->first();
        if ($counter === null || (int) $counter->used < 1) {
            throw new RuntimeException('The admitted reminder credit cannot be reconciled.');
        }
        PlanUsageCounter::refund(
            PlanUsageCounter::SCOPE_WORKSPACE,
            $receipt->workspaceId,
            PlanUsageCounter::METRIC_MESSAGING_CREDITS,
            1,
            $receipt->period,
        );
        $publication->credit_refunded_at = now();
    }

    /** @return array{processed: int, queued: int, reconciled: int, failed: int} */
    public function maintain(int $limit = self::MAX_MAINTENANCE_BATCH): array
    {
        SubmissionFileStripes::assertEntry();
        if ($limit < 1 || $limit > self::MAX_MAINTENANCE_BATCH) {
            throw new InvalidArgumentException('Reminder maintenance limit must be between 1 and 100.');
        }
        $publications = SigningReminderPublication::query()->where(function (Builder $query): void {
            $query->where('state', SigningReminderPublication::PENDING)
                ->orWhere(fn (Builder $query) => $query->where('state', SigningReminderPublication::CLAIMED)
                    ->where('claim_expires_at', '<=', now()))
                ->orWhere(fn (Builder $query) => $query->where('state', SigningReminderPublication::ATTEMPT_STARTED)
                    ->where('attempt_started_at', '<=', now()->subSeconds(self::ATTEMPT_GRACE_SECONDS)))
                ->orWhere('state', SigningReminderPublication::UNKNOWN);
        })->orderBy('updated_at')->orderBy('id')->limit($limit)->get();
        $result = ['processed' => 0, 'queued' => 0, 'reconciled' => 0, 'failed' => 0];
        foreach ($publications as $publication) {
            $result['processed']++;
            try {
                if (in_array($publication->state, [
                    SigningReminderPublication::ATTEMPT_STARTED, SigningReminderPublication::UNKNOWN,
                ], true)) {
                    $this->reconcile($publication);
                    $result['reconciled']++;
                } elseif ($publication->expires_at->lte(now())) {
                    $this->retireUnstarted($publication->uuid, 'expired');
                    $result['reconciled']++;
                } else {
                    PublishSigningReminder::dispatch($publication->uuid);
                    $result['queued']++;
                }
            } catch (Throwable) {
                $result['failed']++;
                self::report($publication->uuid, 'publication_maintenance_failed');
            }
        }

        return $result;
    }

    private function find(string $uuid): SigningReminderPublication
    {
        if (!Str::isUuid($uuid)) {
            throw new InvalidArgumentException('A reminder publication UUID is required.');
        }

        return SigningReminderPublication::where('uuid', $uuid)->firstOrFail();
    }

    private function outcome(SigningReminderPublication $publication): SigningReminderPublicationOutcome
    {
        return new SigningReminderPublicationOutcome($publication->uuid, $publication->state);
    }

    public static function report(string $uuid, string $classification): void
    {
        SubmissionFileStripes::assertEntry();
        if (!Str::isUuid($uuid) || !in_array($classification, [
            'publication_wake_up_failed', 'publication_maintenance_failed', 'publication_job_failed',
            'phone_transport_unknown', 'phone_receipt_missing', 'accepted_email_receipt_missing',
        ], true)) {
            throw new InvalidArgumentException('Invalid reminder diagnostic classification.');
        }
        try {
            FailOpenReporter::report(
                new RuntimeException('Signing reminder publication requires operational recovery.'),
                'signing.reminder_publication',
                'Inspect the durable attempt and receipt; do not replay an admitted transport.',
                ['publication_uuid' => $uuid, 'classification' => $classification],
            );
        } catch (Throwable) {
            try {
                \error_log('Formy: signing reminder publication diagnostic is unavailable.', 4);
            } catch (Throwable) {
                // Durable work and admitted evidence do not depend on a logging sink.
            }
        }
    }
}
