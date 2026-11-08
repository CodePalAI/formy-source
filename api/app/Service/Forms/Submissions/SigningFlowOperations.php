<?php

namespace App\Service\Forms\Submissions;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Observability\FailOpenReporter;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowNotResumableException;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningNotifier;
use App\Services\Signing\SigningReminderInvitePermit;
use App\Services\Signing\SigningReminderPublisher;
use App\Services\Signing\SigningReminderSnapshot;
use Closure;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

final class SigningFlowOperations
{
    public function __construct(private readonly FormDefinitionOperations $forms)
    {
    }

    public function remind(User $actor, Form $target, int $id, int $formRevision, int $submissionRevision): array
    {
        SubmissionFileStripes::assertEntry();
        $resolved = Form::withTrashed()->whereKey($target->id)->firstOrFail();
        Gate::forUser($actor)->authorize('update', $resolved);
        $renderer = SigningReminderSnapshot::rendererFingerprint();
        $readSet = new EntitlementReadSet(
            EntitlementProfile::SubmissionQuota,
            [$resolved->workspace_id],
            [$resolved->id => $resolved->workspace_id],
        );
        $roots = app(NativeEntitlementRoots::class);
        $review = $roots->run(
            $readSet,
            [$actor->id],
            fn (NativeEntitlementScope $scope) => $this->reviewed(
                $actor,
                $resolved,
                $id,
                $formRevision,
                $submissionRevision,
                fn (Form $form, FormSubmission $submission) => [
                    'permit' => SigningReminderInvitePermit::reviewed(
                        $actor,
                        $form,
                        $submission,
                        $scope,
                        $this->reminderParticipants($actor, $submission),
                    ),
                ],
            ),
        );
        $permit = $review['permit'];
        $permit->claim();
        if ($permit->refusedRecipientId() !== null) {
            $this->recordReminderDiagnosticAfterRelease('warning', 'signing.notifier.invite_cap_reached', [
                'form_id' => $resolved->id,
                'workspace_id' => $resolved->workspace_id,
                'participant_id' => $permit->refusedRecipientId(),
            ]);
        }
        $result = $roots->run(
            $readSet,
            [$actor->id],
            fn (NativeEntitlementScope $scope) => $this->reviewed(
                $actor,
                $resolved,
                $id,
                $formRevision,
                $submissionRevision,
                function (Form $form, FormSubmission $submission) use ($actor, $scope, $permit, $renderer): array {
                    $due = $this->reminderParticipants($actor, $submission);
                    $selected = $permit->consume($actor, $form, $submission, $scope, $due);
                    abort_if($selected === [], 409, trans('messages.signing.reminder_failed'));
                    $workspace = $scope->workspace($form->workspace_id);
                    $previousUsage = PlanPolicy::signedSubmissionsUsed($workspace);
                    $revived = false;
                    foreach ($due as $participant) {
                        $revived = $revived || in_array($participant->status, [
                            FormSubmissionParticipant::STATUS_EXPIRED, FormSubmissionParticipant::STATUS_BOUNCED,
                        ], true);
                        if (!$participant->forceFill([
                            'access_token_hash' => null,
                            'status' => FormSubmissionParticipant::STATUS_PENDING,
                            'last_reminded_at' => now(),
                        ])->save()) {
                            throw new RuntimeException('Reminder participant reset was cancelled.');
                        }
                        $participant->forgetRawSigningToken();
                    }
                    $snapshots = SigningNotifier::make()->prepareReminderUnderQuota(
                        $actor,
                        $form,
                        $submission,
                        $scope,
                        $selected,
                    );
                    if ($revived) {
                        $submission->markRelatedSubmissionChanged();
                        $submission->save();
                    }
                    PlanPolicy::assertSignedUsageAfterWrite($workspace, $previousUsage);
                    $batch = (string) Str::uuid();
                    $canonicalActor = app(UserAuthorizationLock::class)->acquire($actor->id);
                    $publications = [];
                    $invitations = [];
                    foreach ($snapshots as $snapshot) {
                        $channels = array_unique([FormSigningStep::CHANNEL_EMAIL, $snapshot->value('delivery_channel')]);
                        foreach ($channels as $channel) {
                            $publication = SigningReminderPublication::forceCreate([
                                'uuid' => (string) Str::uuid(),
                                'batch_uuid' => $batch,
                                'actor_id' => $actor->id,
                                'actor_security_revision' => $canonicalActor->security_revision,
                                'workspace_id' => $form->workspace_id,
                                'form_id' => $form->id,
                                'submission_id' => $submission->id,
                                'participant_id' => $snapshot->value('participant_id'),
                                'form_revision' => $form->definition_revision,
                                'submission_revision' => $submission->submission_revision,
                                'signing_revision' => $submission->revision,
                                'routing_order' => $submission->current_routing_order,
                                'channel' => $channel,
                                'recipient_binding' => $snapshot->recipientBinding(),
                                'token_hash' => $snapshot->value('token_hash'),
                                'expires_at' => $snapshot->expiresAt(),
                                'renderer_fingerprint' => $renderer,
                                'authority' => json_encode($scope->witness()->value(), JSON_THROW_ON_ERROR),
                                'envelope' => $snapshot->toArray(),
                            ]);
                            $publications[] = $publication->uuid;
                        }
                        $invitations[] = [
                            'submission_id' => $submission->id,
                            'participant_id' => $snapshot->value('participant_id'),
                            'routing_order' => $submission->current_routing_order,
                            'channel' => $snapshot->value('delivery_channel'),
                        ];
                    }

                    return [
                        'reminded' => count($snapshots),
                        '_publications' => $publications,
                        '_invitations' => $invitations,
                        '_due_ids' => array_map(fn ($participant) => $participant->id, $due),
                    ];
                },
            ),
        );
        $target->setRawAttributes($resolved->getAttributes(), true);
        $target->setRelations($resolved->getRelations());
        $publications = $result['_publications'];
        $invitations = $result['_invitations'];
        $dueIds = $result['_due_ids'];
        unset($result['_publications'], $result['_invitations'], $result['_due_ids']);
        foreach ($invitations as $invitation) {
            $this->recordReminderDiagnosticAfterRelease('info', 'signing.participant.invited', $invitation);
        }
        $this->recordReminderDiagnosticAfterRelease('info', 'signing.flow.reminded', [
            'submission_id' => $result['data']['id'],
            'participants' => $dueIds,
        ]);
        $this->publishPreparedRemindersAfterRelease($publications);

        return $result;
    }

    /** @return list<FormSubmissionParticipant> */
    private function reminderParticipants(User $actor, FormSubmission $submission): array
    {
        abort_if($actor->is_blocked, 403);
        abort_unless($submission->routing_status === FormSubmission::ROUTING_IN_PROGRESS, 409, trans('messages.signing.flow_not_running'));
        $due = $submission->participants()
            ->where('revision', $submission->revision)
            ->where('routing_order', $submission->current_routing_order)
            ->orderBy('id')->lockForUpdate()->get()
            ->filter(fn (FormSubmissionParticipant $participant) => $participant->decision === null
                && $participant->status !== FormSubmissionParticipant::STATUS_SUPERSEDED
                && $participant->action !== FormSigningStep::ACTION_CC)
            ->values()->all();
        abort_if($due === [], 409, trans('messages.signing.nobody_to_remind'));
        $minutes = (int) config('signing.abuse.remind_cooldown_minutes', 15);
        $blocked = collect($due)->every(fn (FormSubmissionParticipant $participant) => $participant->last_reminded_at !== null
            && $participant->last_reminded_at->gt(now()->subMinutes($minutes)));
        abort_if($minutes > 0 && $blocked, 429, trans('messages.signing.remind_too_soon', ['minutes' => $minutes]));

        return $due;
    }

    private function recordReminderDiagnosticAfterRelease(string $level, string $message, array $context): void
    {
        SubmissionFileStripes::assertEntry();
        try {
            Log::log($level, $message, $context);
        } catch (Throwable) {
            $this->reportReminderEffectFailureAfterRelease();
        }
    }

    private function publishPreparedRemindersAfterRelease(array $publications): void
    {
        SubmissionFileStripes::assertEntry();
        try {
            app(SigningReminderPublisher::class)->afterPreparation($publications);
        } catch (Throwable) {
            $this->reportReminderEffectFailureAfterRelease();
        }
    }

    private function reportReminderEffectFailureAfterRelease(): void
    {
        SubmissionFileStripes::assertEntry();
        try {
            FailOpenReporter::report(
                new RuntimeException('A signing reminder diagnostic or publication wake-up failed.'),
                'signing.reminder_publication',
                'A reminder side effect could not be completed; inspect the durable publication state.',
            );
        } catch (Throwable) {
            try {
                \error_log('Formy: signing reminder side-effect reporting failed.', 4);
            } catch (Throwable) {
                // The durable publication remains independent of diagnostic availability.
            }
        }
    }

    public function cancel(User $actor, Form $target, int $id, int $formRevision, int $submissionRevision): array
    {
        SubmissionFileStripes::assertEntry();
        $resolved = Form::withTrashed()->whereKey($target->id)->firstOrFail();
        Gate::forUser($actor)->authorize('update', $resolved);
        $readSet = new EntitlementReadSet(
            EntitlementProfile::SubmissionQuota,
            [$resolved->workspace_id],
            [$resolved->id => $resolved->workspace_id],
        );
        $result = app(NativeEntitlementRoots::class)->run(
            $readSet,
            [$actor->id],
            fn (NativeEntitlementScope $scope) => $this->reviewed(
                $actor,
                $resolved,
                $id,
                $formRevision,
                $submissionRevision,
                function (Form $form, FormSubmission $submission) use ($actor, $scope): array {
                    $workspace = $scope->workspace($form->workspace_id);
                    $previousUsage = PlanPolicy::signedSubmissionsUsed($workspace);
                    abort_unless(
                        SigningFlowService::make()->cancelOwnerUnderQuota($actor, $form, $submission, $scope),
                        409,
                        trans('messages.signing.flow_not_running'),
                    );
                    PlanPolicy::assertSignedUsageAfterWrite($workspace, $previousUsage);

                    return ['status' => FormSubmission::ROUTING_CANCELLED];
                },
            ),
        );
        $target->setRawAttributes($resolved->getAttributes(), true);
        $target->setRelations($resolved->getRelations());
        $this->recordOwnerCancellationAfterRelease($result['data']['id'], $actor->id);

        return $result;
    }

    private function recordOwnerCancellationAfterRelease(int $submissionId, int $actorId): void
    {
        SubmissionFileStripes::assertEntry();
        $reportingFailed = false;
        foreach ([
            'signing.flow.cancelled' => ['submission_id' => $submissionId, 'reason' => FormSubmission::ROUTING_CANCELLED],
            'signing.flow.cancelled_by_owner' => ['submission_id' => $submissionId, 'user_id' => $actorId],
        ] as $message => $context) {
            try {
                Log::info($message, $context);
            } catch (Throwable) {
                try {
                    FailOpenReporter::report(
                        new RuntimeException('A committed signing cancellation diagnostic could not be recorded.'),
                        'signing.cancellation_diagnostics',
                        'Cancellation committed; an operational diagnostic is missing.',
                        ['diagnostic' => $message, 'submission_id' => $submissionId, 'user_id' => $actorId],
                    );
                } catch (Throwable) {
                    $reportingFailed = true;
                }
            }
        }
        if ($reportingFailed) {
            try {
                \error_log('Formy: committed signing cancellation diagnostic reporting failed.', 4);
            } catch (Throwable) {
                // Every diagnostic sink may be unavailable; the cancellation is already committed.
            }
        }
    }

    public function reassign(
        User $actor,
        Form $target,
        int $id,
        int $formRevision,
        int $submissionRevision,
        int $participantId,
        array $input,
    ): array {
        return $this->reviewed($actor, $target, $id, $formRevision, $submissionRevision, function (Form $form, FormSubmission $submission) use ($actor, $participantId, $input) {
            $data = Validator::make($input, [
                'email' => ['required', 'email:filter', 'max:255'],
                'name' => ['nullable', 'string', 'max:120'],
            ])->validate();
            abort_unless($submission->hasActiveSigningFlow(), 409, trans('messages.signing.flow_not_running'));
            $participant = $submission->participants()->whereKey($participantId)->lockForUpdate()->firstOrFail();
            abort_if(
                $participant->decision !== null || $participant->revision !== $submission->revision
                || $participant->status === FormSubmissionParticipant::STATUS_SUPERSEDED,
                409,
                trans('messages.signing.participant_already_acted')
            );

            $name = array_key_exists('name', $data) ? $data['name'] : $participant->name;
            if ($participant->email === $data['email'] && $participant->name === $name) {
                return ['notified' => false, 'unchanged' => true];
            }
            $previous = $participant->email;
            $participant->forceFill([
                'email' => $data['email'],
                'name' => $name,
                'access_token_hash' => null,
                'status' => FormSubmissionParticipant::STATUS_PENDING,
                'invited_at' => null,
                'first_viewed_at' => null,
                'phone' => $previous === $data['email'] ? $participant->phone : null,
                'delivery_channel' => $previous === $data['email'] ? $participant->delivery_channel : FormSigningStep::CHANNEL_EMAIL,
                // A number held for texting a private code belongs to whoever
                // was in this slot before; it must not follow the slot to the
                // new person.
                'meta' => collect($participant->meta ?? [])->except(array_merge(
                    ['identity_verified_at', 'identity_method', 'identity_destination', 'identity_shared_mailbox', 'delivery'],
                    $previous === $data['email'] ? [] : ['otp_phone', 'otp_channel_fallback'],
                ))->all(),
            ])->save();
            $participant->forgetRawSigningToken();
            if ($previous !== $data['email']) {
                SigningFlowService::make()->refreshSharedEmailFlags($submission);
            }
            $submission->markRelatedSubmissionChanged();
            $submission->save();
            $isDue = $submission->routing_status === FormSubmission::ROUTING_IN_PROGRESS
                && $participant->routing_order === $submission->current_routing_order;
            $notified = $isDue && SigningNotifier::make()->inviteGroup([$participant], $form) === 1;
            Log::info('signing.participant.reassigned', [
                'submission_id' => $submission->id, 'participant_id' => $participant->id,
                'from' => $previous, 'to' => $data['email'], 'user_id' => $actor->id,
            ]);

            return ['notified' => $notified, 'unchanged' => false];
        });
    }

    public function resume(User $actor, Form $target, int $id, int $formRevision, int $submissionRevision): array
    {
        return $this->reviewed($actor, $target, $id, $formRevision, $submissionRevision, function (Form $form, FormSubmission $submission) use ($actor) {
            abort_unless($submission->routing_status === FormSubmission::ROUTING_CHANGES_REQUESTED, 409, trans('messages.signing.not_awaiting_changes'));
            try {
                $due = SigningFlowService::make()->resumeAfterChanges($submission);
            } catch (SigningFlowNotResumableException) {
                abort(409, trans('messages.signing.not_resumable'));
            }
            abort_if($due === [], 409, trans('messages.signing.revision_limit'));
            $sent = SigningNotifier::make()->inviteGroup($due, $form);
            abort_if($sent !== count($due), 409, trans('messages.signing.reminder_failed'));
            Log::info('signing.flow.resumed', ['submission_id' => $submission->id, 'user_id' => $actor->id]);

            return ['restarted' => true, 'notified' => $sent];
        });
    }

    private function reviewed(
        User $actor,
        Form $target,
        int $id,
        int $formRevision,
        int $submissionRevision,
        Closure $operation,
    ): array {
        return $this->forms->locked($actor, $target, $formRevision, function (Form $form) use ($actor, $id, $submissionRevision, $operation) {
            abort_if($form->trashed(), 404);
            $submission = $form->submissions()->whereKey($id)->lockForUpdate()->firstOrFail();
            $submission->setRelation('form', $form);
            Gate::forUser($actor)->authorize('update', $submission);
            SubmissionRevision::check($submission, $submissionRevision);
            $result = $operation($form, $submission);
            $submission->refresh();

            return [...$result, 'data' => SubmissionRevision::ownerMetadata($form, $submission)];
        });
    }
}
