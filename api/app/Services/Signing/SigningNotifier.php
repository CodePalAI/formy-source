<?php

namespace App\Services\Signing;

use App\Jobs\Signing\DeliverSignedCopiesJob;
use App\Mail\Forms\SigningInvitationMail;
use App\Mail\Forms\SigningOutcomeMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Forms\FormRevision;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionTargetLock;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\WorkspaceInviteCap;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Hands a group of participants their signing links.
 *
 * This exists as its own object because a chain is invited from two very
 * different places — once when the submission first lands, and again each time
 * a decision moves the chain forward — and those two paths must behave
 * identically. If they drift, the first manager gets a well-formed invitation
 * and the second gets something subtly different, which is close to impossible
 * to notice until a customer reports it.
 */
class SigningNotifier
{
    public static function make(): self
    {
        return new self();
    }

    /**
     * @param  array<int,FormSubmissionParticipant>  $participants
     * @return int how many were actually notified
     */
    public function inviteGroup(array $participants, Form $form): int
    {
        if ($participants === []) {
            return 0;
        }

        $owner = $this->resolveOwner($form);
        $sent = 0;

        foreach ($participants as $participant) {
            if (! $this->withinAbuseCap($form)) {
                Log::warning('signing.notifier.invite_cap_reached', [
                    'form_id' => $form->id,
                    'workspace_id' => $form->workspace_id,
                    'participant_id' => $participant->id,
                ]);

                break;
            }

            if ($this->invite($participant, $form, $owner)) {
                $sent++;
            }
        }

        return $sent;
    }

    /**
     * Is this workspace still inside its outbound invitation allowance?
     *
     * Shared with bulk fill invitations rather than counted separately — see
     * WorkspaceInviteCap for why one counter covers both.
     */
    private function withinAbuseCap(Form $form): bool
    {
        return WorkspaceInviteCap::make()->attempt($form->workspace_id);
    }

    /** @param list<int> $participantIds
     *  @return list<SigningReminderSnapshot>
     */
    public function prepareReminderUnderQuota(
        User $actor,
        Form $form,
        FormSubmission $submission,
        NativeEntitlementScope $scope,
        array $participantIds,
    ): array {
        $active = app(NativeEntitlementRoots::class)->active(new EntitlementReadSet(
            EntitlementProfile::SubmissionQuota,
            [$form->workspace_id],
            [$form->id => $form->workspace_id],
        ));
        if ($active !== $scope) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $scope->assertQuotaWorkspaces($form->workspace_id, []);
        $currentActor = app(UserAuthorizationLock::class)->acquire($actor->id);
        $actor->setRawAttributes($currentActor->getAttributes(), true);
        $actor->setRelations($currentActor->getRelations());
        $lockedForm = Form::whereKey($form->id)->where('workspace_id', $form->workspace_id)->firstOrFail();
        $lockedForm->setRelation('workspace', $scope->workspace($form->workspace_id));
        Gate::forUser($actor)->authorize('update', $lockedForm);
        FormRevision::check($lockedForm, $form->definition_revision);
        $locked = $lockedForm->submissions()->whereKey($submission->id)->lockForUpdate()->firstOrFail();
        $locked->setRelation('form', $lockedForm);
        Gate::forUser($actor)->authorize('update', $locked);
        SubmissionRevision::check($locked, $submission->submission_revision);

        return DB::transaction(function () use ($participantIds, $lockedForm, $locked): array {
            if ($participantIds === [] || count(array_unique($participantIds)) !== count($participantIds)
                || array_filter($participantIds, fn ($id) => !is_int($id) || $id < 1)) {
                throw new \InvalidArgumentException('Invalid reminder participant selection.');
            }
            $participants = $locked->participants()->whereIn('id', $participantIds)->orderBy('id')
                ->lockForUpdate()->get();
            if ($participants->count() !== count($participantIds)) {
                throw new EntitlementException(EntitlementFailure::HistoryChanged);
            }
            $owner = $this->resolveOwner($lockedForm);
            $snapshots = [];
            foreach ($participants as $participant) {
                if (!$this->canInvite($participant, $locked)
                    || $participant->action === FormSigningStep::ACTION_CC
                    || $participant->decision !== null
                    || $participant->status !== FormSubmissionParticipant::STATUS_PENDING
                    || $participant->access_token_hash !== null) {
                    throw new EntitlementException(EntitlementFailure::HistoryChanged);
                }
                $token = SigningFlowService::make()->issueTokenFor($participant);
                if ($token === null) {
                    throw new SigningReminderNotSent('Reminder token could not be prepared.');
                }
                $this->markInvited($participant);
                $snapshots[] = SigningReminderSnapshot::capture(
                    $lockedForm,
                    $participant,
                    $owner,
                    front_url('/signing/'.$token),
                );
            }

            return $snapshots;
        });
    }

    private function invite(FormSubmissionParticipant $participant, Form $form, ?User $owner): bool
    {
        return DB::transaction(function () use ($participant, $form, $owner) {
            $submission = SubmissionTargetLock::forId($participant->form_submission_id);
            if ($submission === null || (int) $submission->form_id !== (int) $form->id) {
                Log::warning('signing.invitation.stale_submission', ['participant_id' => $participant->id]);

                return false;
            }
            $form = $submission->form;
            $current = FormSubmissionParticipant::lockForUpdate()->find($participant->id);
            $binding = ['email', 'name', 'phone', 'delivery_channel', 'revision', 'status', 'decision', 'access_token_hash'];
            if (! $current || $current->only($binding) !== $participant->only($binding)) {
                Log::warning('signing.invitation.stale_recipient', ['participant_id' => $participant->id]);

                return false;
            }
            if (!$this->canInvite($current, $submission)) {
                Log::warning('signing.invitation.flow_not_active', ['participant_id' => $current->id]);

                return false;
            }
            $participant->setRawAttributes($current->getAttributes(), true);
            $participant->setRelations([]);

            $token = SigningFlowService::make()->issueTokenFor($participant);

            if (! $token) {
                // No raw token means no usable link. Sending the invitation anyway
                // would show the owner "invited" while the recipient has no way to
                // act, so the chain stalls somewhere nobody is looking.
                Log::error('signing.invitation.missing_token', [
                    'submission_id' => $participant->form_submission_id,
                    'participant_id' => $participant->id,
                ]);

                return false;
            }

            $signingUrl = front_url('/signing/'.$token);

            // Email always goes out, whatever the chosen channel.
            //
            // A WhatsApp message is a notification, not a record: it can be
            // deleted, land on a replaced handset, or arrive on a number that
            // turned out to belong to somebody else. The mail is the durable copy
            // the recipient can find later, and the address is what the audit
            // trail, the identity OTP and the outcome announcement all key on.
            // Sending only the message would trade a stalled chain for a chain
            // nobody can evidence.
            Mail::to($participant->email)->queue((new SigningInvitationMail(
                participant: $participant,
                form: $form,
                signingUrl: $signingUrl,
                ownerName: $owner?->name,
                ownerEmail: $owner?->email,
            ))->afterCommit());

            $this->markInvited($participant);

            // Bulk/API requests may still roll back. Send only after their signing
            // link and delivery ledger can survive a later application failure.
            DB::afterCommit(function () use ($participant, $form, $signingUrl, $owner): void {
                $delivery = $this->deliverOverPhone($participant, $form, $signingUrl, $owner);
                if ($delivery !== null) {
                    // The emailed link may already have been used while HTTP was
                    // pending. Merge only after locking the current evidence row.
                    DB::transaction(function () use ($participant, $delivery): void {
                        $submission = SubmissionTargetLock::forId($participant->form_submission_id);
                        if ($submission === null) {
                            Log::warning('signing.delivery.audit_submission_missing', ['participant_id' => $participant->id]);

                            return;
                        }
                        $current = FormSubmissionParticipant::query()
                            ->where('form_submission_id', $submission->id)
                            ->lockForUpdate()
                            ->find($participant->getKey());
                        if ($current === null) {
                            Log::warning('signing.delivery.audit_participant_missing', [
                                'participant_id' => $participant->getKey(),
                                'delivery_id' => $delivery['delivery_id'] ?? null,
                            ]);

                            return;
                        }
                        if ($current->access_token_hash !== $participant->access_token_hash
                            || $current->email !== $participant->email) {
                            Log::info('signing.delivery.stale_recipient', ['participant_id' => $current->id]);

                            return;
                        }
                        $current->forceFill([
                            'meta' => array_merge((array) $current->meta, ['delivery' => $delivery]),
                        ])->save();
                    });
                }
            });

            Log::info('signing.participant.invited', [
                'submission_id' => $participant->form_submission_id,
                'participant_id' => $participant->id,
                'routing_order' => $participant->routing_order,
                'channel' => $participant->delivery_channel,
            ]);

            return true;
        });
    }

    private function canInvite(FormSubmissionParticipant $participant, FormSubmission $submission): bool
    {
        return (int) $participant->revision === (int) $submission->revision
            && in_array($submission->routing_status, [
                FormSubmission::ROUTING_IN_PROGRESS,
                FormSubmission::ROUTING_COMPLETED,
            ], true)
            && ($participant->action === FormSigningStep::ACTION_CC
                || ($submission->routing_status === FormSubmission::ROUTING_IN_PROGRESS
                    && (int) $participant->routing_order === (int) $submission->current_routing_order));
    }

    private function markInvited(FormSubmissionParticipant $participant): void
    {
        if (!$participant->forceFill(array_filter([
            'status' => $participant->action === FormSigningStep::ACTION_CC
                ? null
                : FormSubmissionParticipant::STATUS_NOTIFIED,
            'invited_at' => now(),
        ]))->save()) {
            throw new \RuntimeException('Signing invitation save was cancelled.');
        }
    }

    /**
     * Send the link over WhatsApp or SMS when the step asked for it.
     *
     * Returns an audit fragment, or null when there was nothing to attempt.
     * Never throws and never blocks the invitation: the email is already away,
     * so every failure here is a degraded notification rather than a failed
     * one. That asymmetry is the reason the return value is recorded — from
     * the owner's side "invited" would otherwise look identical whether the
     * WhatsApp arrived or was rejected by the provider.
     *
     * @return array<string,mixed>|null
     */
    private function deliverOverPhone(
        FormSubmissionParticipant $participant,
        Form $form,
        string $signingUrl,
        ?User $owner,
    ): ?array {
        $channel = $participant->delivery_channel;

        if (! OutboundMessage::isChannel($channel)) {
            return null;
        }

        if (blank($participant->phone)) {
            // Asked for WhatsApp, gave us no number. Worth recording: the
            // owner chose a channel and silently got mail instead.
            return [
                'channel' => $channel,
                'delivered' => false,
                'error_code' => 'missing_phone',
                'fell_back_to_email' => true,
            ];
        }

        $phone = PhoneNumber::parse($participant->phone);

        if (! $phone instanceof PhoneNumber) {
            return [
                'channel' => $channel,
                'delivered' => false,
                'error_code' => 'invalid_phone',
                'fell_back_to_email' => true,
            ];
        }

        // A landline is a legitimate WhatsApp destination but no carrier will
        // deliver an SMS to it. Caught here so the chain records why it fell
        // back, rather than handing the provider a number it will accept and
        // never deliver.
        if (! $phone->supportsChannel($channel)) {
            return [
                'channel' => $channel,
                'delivered' => false,
                'error_code' => 'phone_not_sms_capable',
                'fell_back_to_email' => true,
            ];
        }

        try {
            $result = MessageDispatcher::make()->send(
                new OutboundMessage(
                    to: $phone,
                    channel: $channel,
                    templateVariables: $this->templateVariablesFor($participant, $form, $signingUrl, $owner),
                    body: $this->messageBodyFor($participant, $form, $signingUrl, $owner),
                    metaTemplate: $channel === OutboundMessage::CHANNEL_WHATSAPP
                        ? MetaTemplateFactory::invitation(
                            $this->templateVariablesFor($participant, $form, $signingUrl, $owner),
                            $this->localeFor($participant),
                        )
                        : null,
                    purpose: OutboundMessage::PURPOSE_INVITATION,
                    expiresAt: $participant->token_expires_at?->toImmutable(),
                    context: [
                        'submission_id' => $participant->form_submission_id,
                        'participant_id' => $participant->id,
                    ],
                ),
                $form->workspace_id,
            );
        } catch (\Throwable $e) {
            // The contract says a provider reports failure rather than throwing,
            // but a message is assembled from user-controlled text — a form
            // title carrying invalid UTF-8 makes the template encoder throw,
            // and a future driver may not honour the contract at all.
            //
            // Letting that escape would abort invite() *after* the email had
            // already been queued: the recipient holds a link while the
            // participant is never marked notified, so the chain waits forever
            // on somebody who is looking at the document. A degraded
            // notification must never become a broken invitation.
            Log::error('signing.delivery.threw', [
                'participant_id' => $participant->id,
                'channel' => $channel,
                'exception' => $e::class,
            ]);

            return [
                'channel' => $channel,
                'delivered' => false,
                'error_code' => 'delivery_exception',
                'error_message' => 'Phone delivery failed; the email invitation remains available.',
                'fell_back_to_email' => true,
            ];
        }

        return array_merge($result->toAudit(), [
            'channel' => $channel,
            'to' => $phone->masked(),
            'fell_back_to_email' => ! $result->accepted,
        ]);
    }

    /**
     * The text of the message.
     *
     * Written in the recipient's language rather than the workspace's: the
     * whole point of this channel is that it reaches someone on their phone,
     * and a Hebrew speaker who receives an English SMS about a legal document
     * is being asked to trust a link they cannot read.
     */
    private function messageBodyFor(
        FormSubmissionParticipant $participant,
        Form $form,
        string $signingUrl,
        ?User $owner,
    ): string {
        return SigningInvitationContent::body(
            $participant->action,
            $participant->name,
            $form->title,
            $owner?->name ?: config('app.name'),
            $signingUrl,
            $this->localeFor($participant),
        );
    }

    /**
     * WhatsApp template substitutions, in the order the approved template
     * declares them. Kept beside the body so the two cannot drift.
     *
     * @return array<string,string>
     */
    private function templateVariablesFor(
        FormSubmissionParticipant $participant,
        Form $form,
        string $signingUrl,
        ?User $owner,
    ): array {
        return SigningInvitationContent::variables(
            $participant->name,
            (string) $form->title,
            (string) ($owner?->name ?: config('app.name')),
            $signingUrl,
            $this->localeFor($participant),
        );
    }

    private function localeFor(FormSubmissionParticipant $participant): string
    {
        return $participant->locale ?: (string) config('app.locale', 'he');
    }

    /**
     * Tell everyone how the document ended.
     *
     * Sent to every party that took part, not only the owner. Someone who
     * signed two weeks ago has no other way to learn the outcome, and "did
     * that ever get approved?" is exactly the question this feature exists to
     * stop people having to ask. The respondent hears it too, unless the
     * owner keeps the round from them. {@see OutcomeRecipients} decides who.
     *
     * A completed round is announced with its signed PDF. Producing it takes
     * a headless browser, which belongs on a queue worker rather than in the
     * last signer's request, so {@see DeliverSignedCopiesJob} sends those
     * mails and this returns 0.
     *
     * @return int how many were told now
     */
    public function announceOutcome(
        FormSubmission $submission,
        string $outcome,
        ?FormSubmissionParticipant $decidedBy = null
    ): int {
        $form = $submission->form;

        if (! $form) {
            return 0;
        }

        if ($outcome === 'completed' && DeliverSignedCopiesJob::isEnabledFor($form, $submission)) {
            try {
                Bus::dispatch(new DeliverSignedCopiesJob((int) $submission->id, (int) $submission->revision));
            } catch (Throwable $e) {
                // Reached on the sync queue, where the job runs inside this
                // request and a failed render is thrown back here after the
                // job's failed() has sent everyone a download link instead.
                // The decision is recorded either way; the signer must not
                // see an error for it.
                report($e);
            }

            return 0;
        }

        $recipients = OutcomeRecipients::for($submission);

        foreach ($recipients as $recipient) {
            // The comment was written for the people in the round. Someone
            // who is only the respondent hears that it stopped, not what was
            // written about it.
            $respondentOnly = $recipient['roles'] === [OutcomeRecipients::ROLE_RESPONDENT];

            Mail::to($recipient['email'])->queue(new SigningOutcomeMail(
                form: $form,
                submission: $submission,
                outcome: $outcome,
                recipientLocale: $recipient['locale'],
                declinedBy: $decidedBy?->name ?: $decidedBy?->label,
                reason: $respondentOnly ? null : $decidedBy?->decision_comment,
                copy: SigningOutcomeMail::COPY_NONE,
                forOwner: $recipient['owner'],
            ));
        }

        Log::info('signing.outcome.announced', [
            'submission_id' => $submission->id,
            'outcome' => $outcome,
            'recipients' => count($recipients),
        ]);

        return count($recipients);
    }

    private function resolveOwner(Form $form): ?User
    {
        return $form->creator ?? $form->workspace?->users()->first();
    }
}
