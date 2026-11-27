<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Forms\ExternalSubmissionFileLinkPolicy;
use App\Service\Forms\RepeaterDisplay;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Storage\FilenameUrlEncoder;
use App\Services\Messaging\PhoneNumber;
use App\Services\Signing\ParticipantAccess;
use App\Services\Signing\ParticipantAccessResolver;
use App\Services\Signature\SignatureEvidenceBuilder;
use App\Services\Signature\SignatureEvidenceIntegrity;
use App\Services\Signature\SignatureStamps;
use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signature\SignerVerificationException;
use App\Services\Signing\SignerNameMatcher;
use App\Services\Signing\SigningChainEvidence;
use App\Services\Signing\SigningDocumentPolicy;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningNotifier;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\URL;

/**
 * The participant side of a signing round-trip.
 *
 * Every request here is unauthenticated and arrives from an email link. The
 * person on the other end usually has no account with us and never will, so
 * two things are non-negotiable: the token is checked identically on every
 * endpoint (via {@see ParticipantAccessResolver}, never inline), and no
 * response ever distinguishes "wrong" from "not yours" in a way that helps
 * someone enumerate documents.
 */
class ParticipantSigningController extends Controller
{
    public function show(Request $request, string $token)
    {
        return DB::transaction(function () use ($request, $token) {
            $access = ParticipantAccessResolver::make()->resolve($token, lockForUpdate: true);

            if (! $access->mayReadDocument()) {
                return $this->error($this->state($access), 404);
            }

            $document = $access->mayReadContents() ? $this->document($access) : null;

            // Opening the link is evidence of receipt, and it is the only signal
            // an owner has that a silent manager actually got the email. Recorded
            // once so a reminder cannot overwrite the original moment.
            if ($access->tokenVerified && $access->participant->first_viewed_at === null) {
                $access->participant->forceFill(['first_viewed_at' => now()])->save();

                if ($access->participant->status === FormSubmissionParticipant::STATUS_NOTIFIED) {
                    $access->participant->forceFill([
                        'status' => FormSubmissionParticipant::STATUS_VIEWED,
                    ])->save();
                }
            }

            return $this->success($this->state($access) + [
                'document' => $document,
                'journey_context' => $access->tokenVerified
                    ? app(\App\Service\Journey\JourneyFormProof::class)->mint($access->submission?->form, 'signing', $request)
                    : null,
            ]);
        });
    }

    /**
     * Send this participant a one-time code, when their step demands one.
     *
     * The address is taken from the participant row, never from the request.
     * Letting a caller nominate the address would turn an identity check into
     * a way of redirecting the proof to somewhere they already control.
     */
    public function requestCode(string $token, SignerIdentityVerifier $verifier)
    {
        $access = ParticipantAccessResolver::make()->resolve($token);

        if (! $access->isActionable()) {
            return $this->error($this->state($access), 409);
        }

        if (! $this->requiresIdentityVerification($access->participant)) {
            return $this->error(['message' => trans('messages.signing.verification_not_required')], 422);
        }

        $form = $access->submission->form;

        if (! $form) {
            return $this->error(['message' => trans('messages.signing.verification_unavailable')], 409);
        }

        // Both come off the participant row, never the request. The owner chose
        // this channel and this number when they built the chain; letting the
        // caller nominate either would turn an identity check into a way of
        // redirecting the proof.
        [$channel, $phone, $upgraded] = self::codeRoute($access->participant);

        try {
            $result = $verifier->requestCode(
                $form,
                $access->participant->email,
                $channel,
                $phone,
                // Codes are held per participant, not per mailbox. Two signers
                // who share an address would otherwise share one code and one
                // cooldown, and either could confirm on the other's behalf.
                self::codeSubject($access->participant),
            );
        } catch (SignerVerificationException $e) {
            return $this->error(['message' => $e->getMessage()], 429);
        }

        if ($upgraded && $result['channel'] === SignerIdentityVerifier::DELIVERY_EMAIL) {
            $this->recordCodeFallback($token);
        }

        return $this->success([
            'expires_in' => $result['expires_in'],
            // Which channel actually carried the code. The page has to say
            // "check your phone" or "check your mail" correctly, and a request
            // for a phone code can legitimately land on email — the plan may
            // not include phone delivery, or the provider may be down.
            'channel' => $result['channel'],
            // Echoed so the page can say "we sent a code to d***@example.com"
            // without the recipient having to guess which address we used.
            'email_hint' => self::maskEmail($access->participant->email),
            'phone_hint' => $result['channel'] === SignerIdentityVerifier::DELIVERY_EMAIL
                ? null
                : self::maskPhone($phone),
            // Lets the page warn that a code read from a mailbox several people
            // share does not say which of them read it.
            'shared_mailbox' => $result['channel'] === SignerIdentityVerifier::DELIVERY_EMAIL
                && self::sharesEmail($access->participant),
        ]);
    }

    /**
     * Where this participant's one-time code goes.
     *
     * Normally the channel and number the step was sent over. When several
     * signers of the same document share one mailbox and we hold this signer's
     * own mobile number, the code goes there instead: a code delivered to a
     * shared inbox can be read by any of them, so it says nothing about who
     * actually signed.
     *
     * @return array{0: ?string, 1: ?string, 2: bool} channel, phone, upgraded
     */
    private static function codeRoute(FormSubmissionParticipant $participant): array
    {
        $ownPhone = filled($participant->phone)
            && $participant->delivery_channel !== FormSigningStep::CHANNEL_EMAIL;
        $personal = $participant->meta['otp_phone'] ?? null;

        if (! $ownPhone && self::sharesEmail($participant) && is_string($personal) && $personal !== '') {
            return [FormSigningStep::CHANNEL_SMS, $personal, true];
        }

        return [$participant->delivery_channel, $participant->phone, false];
    }

    private static function codeSubject(FormSubmissionParticipant $participant): string
    {
        return 'participant:' . $participant->id;
    }

    private static function sharesEmail(FormSubmissionParticipant $participant): bool
    {
        return (int) ($participant->meta['shared_email'] ?? 0) > 1;
    }

    /**
     * The personal SMS could not be sent (no messaging credits, or phone
     * delivery is not in the plan) and the code went to the shared mailbox.
     * Recorded so the certificate does not present that code as tying the
     * signature to one person.
     */
    private function recordCodeFallback(string $token): void
    {
        DB::transaction(function () use ($token) {
            $current = ParticipantAccessResolver::make()->resolve($token, lockForUpdate: true);

            if (! $current->participant) {
                return;
            }

            $current->participant->forceFill([
                'meta' => array_merge($current->participant->meta ?? [], [
                    'otp_channel_fallback' => [
                        'at' => now()->toIso8601String(),
                        'reason' => 'sms_unavailable',
                    ],
                ]),
            ])->save();

            Log::info('signing.identity.otp_channel_fallback', [
                'submission_id' => $current->participant->form_submission_id,
                'participant_id' => $current->participant->id,
                'reason' => 'sms_unavailable',
            ]);
        });
    }

    /**
     * Confirm the code and record the verification against this participant.
     */
    public function confirmCode(Request $request, string $token, SignerIdentityVerifier $verifier)
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:12'],
        ]);

        $access = ParticipantAccessResolver::make()->resolve($token);

        if (! $access->isActionable()) {
            return $this->error($this->state($access), 409);
        }

        $form = $access->submission->form;

        if (! $form) {
            return $this->error(['message' => trans('messages.signing.verification_unavailable')], 409);
        }

        try {
            $confirmation = $verifier->confirmCode(
                $form,
                $access->participant->email,
                $validated['code'],
                self::codeSubject($access->participant),
            );
        } catch (SignerVerificationException $e) {
            return $this->error(['message' => $e->getMessage()], 422);
        }

        [, $codePhone] = self::codeRoute($access->participant);
        $byEmail = $confirmation['channel'] === SignerIdentityVerifier::DELIVERY_EMAIL;
        // Masked, as it is printed: enough for a reader of the certificate to
        // see which number or mailbox the code reached, not enough to learn it.
        $destination = $byEmail
            ? self::maskEmail($access->participant->email)
            : self::maskPhone($codePhone);
        $sharedMailbox = $byEmail && self::sharesEmail($access->participant);

        // Recorded on the participant rather than handed back as a bearer
        // token: the link already proves who this is, and a second credential
        // would only be one more thing to leak.
        return DB::transaction(function () use ($token, $confirmation, $destination, $sharedMailbox) {
            $current = ParticipantAccessResolver::make()->resolve($token, lockForUpdate: true);

            if (! $current->isActionable() || ! $current->tokenVerified) {
                return $this->error($this->state($current), 409);
            }

            $meta = array_merge($current->participant->meta ?? [], [
                'identity_verified_at' => now()->toIso8601String(),
                // Names the channel the code actually travelled over, so the
                // evidence record does not claim email for a code the signer
                // read off a WhatsApp message.
                'identity_method' => $confirmation['channel'] . '_otp',
                'identity_destination' => $destination,
            ]);
            // A code read from a mailbox several signers share proves only that
            // one of them opened it. Kept so the certificate says so instead
            // of presenting the code as tying this signature to one person.
            if ($sharedMailbox) {
                $meta['identity_shared_mailbox'] = true;
            } else {
                unset($meta['identity_shared_mailbox']);
            }

            $current->participant->forceFill(['meta' => $meta])->save();
            $current->submission->markRelatedSubmissionChanged();
            $current->submission->save();

            return $this->success(['verified' => true]);
        });
    }

    /**
     * Record this participant's decision and move the chain on.
     *
     * The whole thing runs under a row lock because two managers clicking at
     * the same moment must not both believe they were the last one: that is
     * how a chain either advances twice or completes with a step unsigned.
     */
    public function submit(Request $request, string $token)
    {
        $validated = $request->validate([
            'decision' => ['required', 'string', 'in:approved,changes_requested,declined'],
            'comment' => ['nullable', 'string', 'max:2000'],
            // Validated at the door rather than only where it is rendered.
            // The pad produces a base64 PNG and the keyboard fallback a typed
            // name; anything else is not a signature, and storing it would
            // leave something unrenderable sitting in a legal record.
            'signature' => [
                'nullable',
                'string',
                'max:500000',
                'regex:/^(typed:.{1,120}|data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+)$/s',
            ],
            'consent' => ['nullable', 'array'],
            'consent.accepted' => ['nullable', 'boolean'],
            'consent.disclosure_version' => ['nullable', 'string', 'max:60'],
            'consent.disclosure_hash' => ['nullable', 'string', 'max:64'],
            'consent.agreement_locale' => ['nullable', 'string', 'max:10'],
            'consent.accepted_at' => ['nullable', 'string', 'max:40'],
            'document_template_hash' => ['nullable', 'string', 'size:64'],
            // The signer's own statement of who they are. Only asked of
            // someone who shares a mailbox with another signer of the same
            // document, and only a statement: it is recorded, not checked.
            'typed_name' => ['nullable', 'string', 'max:500'],
            'declared' => ['nullable', 'boolean'],
            // The company stamp under the signature, as separate layers. Read
            // and re-encoded by SignatureStamps, never stored as posted.
            'stamp' => ['nullable', 'array'],
        ]);

        $resolver = ParticipantAccessResolver::make();
        $access = $resolver->resolve($token);

        if (! $access->isActionable()) {
            // Deliberately 409, not 403: nothing is wrong with the caller or
            // their link, the document simply moved on. The client renders the
            // matching explanation rather than a failure.
            return $this->error($this->state($access), 409);
        }

        $participant = $access->participant;

        // Snapshotted onto the participant when the chain started, so the rule
        // cannot change under somebody halfway through deciding. Enforced here
        // rather than only hidden in the client: a step configured not to allow
        // corrections must not be able to pause the chain.
        if ($validated['decision'] === FormSubmissionParticipant::DECISION_CHANGES_REQUESTED
            && ! ($participant->meta['can_request_changes'] ?? true)) {
            return $this->error([
                'message' => trans('messages.signing.changes_not_allowed'),
            ], 422);
        }

        // A signature step must actually carry a signature. Accepting an empty
        // one would produce a legally worthless row that nonetheless reads as
        // "signed" on the dashboard and on the certificate.
        if ($validated['decision'] === FormSubmissionParticipant::DECISION_APPROVED
            && $participant->action === FormSigningStep::ACTION_SIGN
            && blank($validated['signature'] ?? null)) {
            return $this->error([
                'message' => trans('messages.signing.signature_required'),
            ], 422);
        }

        // A step that asks for a company stamp under the signature. Checked
        // and drawn here, before the lock; stored once the decision lands.
        // Only the signer applies a stamp, so it only ever arrives with their
        // own approval.
        $stampEntry = null;
        $stampMode = $validated['decision'] === FormSubmissionParticipant::DECISION_APPROVED
            && $participant->action === FormSigningStep::ACTION_SIGN
            ? self::stampMode($participant, $access->submission)
            : SignatureStamps::MODE_OFF;
        if ($stampMode !== SignatureStamps::MODE_OFF) {
            $rawStamp = $request->input('stamp');
            $typed = str_starts_with((string) ($validated['signature'] ?? ''), 'typed:');
            if (is_array($rawStamp) && $rawStamp !== []) {
                try {
                    $stampEntry = SignatureStamps::parse($rawStamp, requireSignature: ! $typed);
                } catch (\InvalidArgumentException $e) {
                    return $this->error([
                        'message' => trans('messages.form.signature_stamp.' . $e->getMessage()),
                    ], 422);
                }
            } elseif ($stampMode === SignatureStamps::MODE_REQUIRED) {
                return $this->error([
                    'message' => trans('messages.signing.stamp_required'),
                ], 422);
            }
        }

        // A step configured to demand identity verification must actually
        // demand it. A control the owner ticked that silently does nothing is
        // worse than not offering it: they believe a check is in force.
        if ($this->requiresIdentityVerification($participant)
            && blank($participant->meta['identity_verified_at'] ?? null)) {
            return $this->error([
                'message' => trans('messages.signing.identity_verification_required'),
            ], 422);
        }

        // Several signers of this document open their links from one mailbox,
        // so neither the link nor a code sent there says which of them is
        // acting. Each states who they are. A name that differs from the one
        // the document was sent to is recorded as such, never refused: the
        // statement is the signer's own declaration, not an identity check.
        $statementName = SignerNameMatcher::clean($validated['typed_name'] ?? null);
        $statementDeclared = $request->boolean('declared');
        if (self::requiresIdentityStatement($participant)) {
            if ($statementName === '' || ! $statementDeclared) {
                return $this->error([
                    'message' => trans('messages.signing.identity_statement_required'),
                ], 422);
            }

            $length = mb_strlen($statementName);
            if ($length < 2 || $length > 191) {
                return $this->error([
                    'message' => trans('messages.signing.identity_statement_name_invalid'),
                ], 422);
            }
        }

        $consent = SignatureEvidenceBuilder::buildConsentRecord(
            $validated['consent'] ?? null,
            $request->ip(),
            $request->userAgent(),
        );

        // Intent to sign is what separates a signature from a picture of one,
        // and it is personal: each signer agrees for themselves. Inheriting
        // the respondent's consent would mean nobody in the chain but the
        // first person ever actually agreed to anything.
        //
        // Keyed on the signature rather than on the step's action, because
        // the signature is stored on the strength of the decision alone and
        // is printed on the certificate for anyone who gave one. A signature
        // posted against an `approve` step would otherwise be recorded, and
        // printed, with no intent behind it at all.
        $signatureOffered = $validated['decision'] === FormSubmissionParticipant::DECISION_APPROVED
            && filled($validated['signature'] ?? null);

        if (($signatureOffered || $participant->action === FormSigningStep::ACTION_SIGN)
            && $validated['decision'] === FormSubmissionParticipant::DECISION_APPROVED
            && $consent === null) {
            return $this->error([
                'message' => trans('messages.signing.consent_required'),
            ], 422);
        }

        // Only kept for a decision that actually carries one. A decline has no
        // signature, and storing whatever was posted alongside it would put an
        // image next to a refusal on the certificate.
        $signature = $validated['decision'] === FormSubmissionParticipant::DECISION_APPROVED
            ? ($validated['signature'] ?? null)
            : null;

        // The stamp's layers are written before the lock, so a storage
        // failure is reported to the signer instead of half-recording their
        // decision, and removed again if the decision does not land.
        $stamp = null;
        if ($stampEntry !== null) {
            $stamp = $this->storeStamp($access->submission?->form, $stampEntry, $signature);
            if ($stamp === null) {
                return $this->error([
                    'message' => trans('messages.signing.stamp_store_failed'),
                ], 503);
            }
            $signature = $stamp['signature'];
        }

        $decide = function () use ($participant, $validated, $request, $signature, $consent, $resolver, $token, $statementName, $statementDeclared, $stamp) {
            // The submission is locked first and in the same order as every
            // other writer, so a decision cannot land on a document that was
            // cancelled, declined or paused while this request was in flight.
            // Without it, one member of a parallel group declining and another
            // approving at the same moment both succeed, and the approver is
            // shown a receipt for a document that is already dead.
            $current = $resolver->resolve($token, lockForUpdate: true);
            $submission = $current->submission;

            if (!$current->isActionable() || !$current->tokenVerified || ! $submission
                || $submission->routing_status !== FormSubmission::ROUTING_IN_PROGRESS
                || $submission->revision !== $participant->revision
                || $submission->current_routing_order !== $participant->routing_order) {
                return null;
            }

            $fresh = $current->participant;

            if (! $fresh || $fresh->decision !== null) {
                return null;
            }

            // Reassignment and reminders can rotate the token without
            // changing status. Never carry earlier authorization across a lock.
            if ($this->requiresIdentityVerification($fresh)
                && blank($fresh->meta['identity_verified_at'] ?? null)) {
                return null;
            }

            // Re-read under the lock: a reassignment elsewhere in the chain
            // can make this mailbox shared after the page was loaded.
            $statement = null;
            if (self::requiresIdentityStatement($fresh)) {
                $length = mb_strlen($statementName);
                if (! $statementDeclared || $length < 2 || $length > 191) {
                    return null;
                }

                $statement = [
                    'typed_name' => $statementName,
                    'expected_name' => filled($fresh->name) ? (string) $fresh->name : null,
                    'matches_expected' => SignerNameMatcher::matches($statementName, $fresh->name),
                    'declared_at' => now()->toIso8601String(),
                    'ip' => $request->ip(),
                    'user_agent' => substr((string) $request->userAgent(), 0, 500),
                ];
            }

            $documentForm = $this->participantForm($submission, $fresh);
            if ($documentForm->document_template !== null
                && $validated['decision'] === FormSubmissionParticipant::DECISION_APPROVED) {
                \App\Services\Pdf\FormDocumentTemplate::assertAvailable();
                \App\Services\Pdf\FormDocumentTemplate::assertCurrentHash(
                    $documentForm,
                    $validated['document_template_hash'] ?? null,
                );
                \App\Services\Pdf\FormDocumentTemplate::readSource($documentForm->document_template);
            }

            $fresh->forceFill([
                'status' => match ($validated['decision']) {
                    FormSubmissionParticipant::DECISION_DECLINED => FormSubmissionParticipant::STATUS_DECLINED,
                    // Sending a document back is not approving it. Recording
                    // it as completed would advance the chain to the next
                    // signer — the opposite of what was asked — with this
                    // person's name against a document they rejected.
                    FormSubmissionParticipant::DECISION_CHANGES_REQUESTED => FormSubmissionParticipant::STATUS_CHANGES_REQUESTED,
                    default => FormSubmissionParticipant::STATUS_COMPLETED,
                },
                'decision' => $validated['decision'],
                'decision_comment' => $validated['comment'] ?? null,
                'completed_at' => now(),
                // The signature is the entire point of a `sign` step. Recording
                // the decision without it produces a row that reads as signed
                // on the dashboard, prints as signed on the certificate, and
                // has no signature behind it anywhere.
                'signature' => $signature,
                'signature_kind' => $signature === null
                    ? null
                    : (str_starts_with($signature, 'typed:') ? 'typed' : 'drawn'),
                // The hash is deliberately kept. It is no longer an authority
                // to act — the status above settles that, and every path
                // re-checks it — but it remains the only proof of *which*
                // token the caller holds. Clearing it would mean we could no
                // longer tell this signer from someone who was removed from
                // the chain still holding an older link, so the person who
                // actually signed could no longer be shown what they signed.
                // True revocations (cancel, supersede, reassign) still clear
                // it, because there nobody should be reading anything.
                'meta' => array_merge($fresh->meta ?? [], array_filter([
                    'decided_ip' => $request->ip(),
                    'decided_user_agent' => substr((string) $request->userAgent(), 0, 500),
                    'consent' => $consent,
                    'identity_statement' => $statement,
                    'stamp' => $stamp['record'] ?? null,
                ], fn ($value) => $value !== null)),
            ])->save();

            // Seal the decision into the hash chain, in the same transaction
            // and under the same submission lock that serialises decisions —
            // so two people acting at once cannot chain onto the same
            // predecessor and produce two competing tips.
            SigningChainEvidence::seal($submission, $fresh);

            $service = SigningFlowService::make();
            $advanced = ['completed' => false, 'due' => []];
            if ($validated['decision'] === FormSubmissionParticipant::DECISION_DECLINED) {
                $service->cancel($submission, FormSubmission::ROUTING_DECLINED);
            } elseif ($validated['decision'] === FormSubmissionParticipant::DECISION_CHANGES_REQUESTED) {
                $service->requestChanges($submission, $fresh);
            } else {
                $advanced = $service->advance($submission->id);
            }

            return [
                'participant' => $fresh,
                'submission' => $submission->fresh()->setRelation('form', $submission->form),
                'advanced' => $advanced,
            ];
        };

        // A decision that does not land, refused or thrown (a template that
        // changed, a chain that cannot be sealed), leaves no stamp behind.
        try {
            $result = DB::transaction($decide);
        } catch (\Throwable $exception) {
            if ($stamp !== null) {
                SignatureStamps::delete($access->submission?->form_id, SignatureStamps::fileNames($stamp['record']));
            }

            throw $exception;
        }

        if (! $result) {
            if ($stamp !== null) {
                SignatureStamps::delete($access->submission?->form_id, SignatureStamps::fileNames($stamp['record']));
            }

            return $this->error($this->state($resolver->resolve($token)), 409);
        }

        if ($stamp !== null) {
            app(\App\Service\Forms\SubmissionFileRegistryService::class)
                ->trackStampFiles($result['submission'], SignatureStamps::fileNames($stamp['record']));
        }

        return $this->success($this->afterDecision($result, $validated['decision']));
    }

    /**
     * A declined step ends the round-trip for everyone.
     *
     * Continuing to the next manager after a refusal would collect signatures
     * for a document that is already dead, and every one of those is a real
     * person's name on something that will never take effect.
     */
    private function afterDecision(array $committed, string $decision): array
    {
        $participant = $committed['participant'];
        $submission = $committed['submission'];
        $advanced = $committed['advanced'];
        if ($decision === FormSubmissionParticipant::DECISION_DECLINED) {
            Log::info('signing.participant.declined', [
                'submission_id' => $participant->form_submission_id,
                'participant_id' => $participant->id,
            ]);
            SigningNotifier::make()->announceOutcome($submission, 'declined', $participant);
        } elseif ($decision === FormSubmissionParticipant::DECISION_CHANGES_REQUESTED) {
            Log::info('signing.participant.changes_requested', [
                'submission_id' => $participant->form_submission_id,
                'participant_id' => $participant->id,
            ]);
        } elseif ($advanced['due'] !== []) {
            SigningNotifier::make()->inviteGroup($advanced['due'], $submission->form);
        }
        if ($advanced['completed']) {
            SigningNotifier::make()->announceOutcome($submission, 'completed');
        }

        // The stored PDF was rendered when the response landed — before anybody
        // signed it. Every signature and approval since then belongs in the
        // file, and nothing else re-renders it: the generation job is dispatched
        // from `FormSubmitted` alone. Without this, an owner downloading a
        // completed document either gets a copy showing none of the approvals
        // that are the whole point of the round-trip, or pays for a full
        // Browsershot render inside their own download request.
        $this->queuePdfRefresh((int) $participant->form_submission_id);

        return [
            'state' => match ($decision) {
                FormSubmissionParticipant::DECISION_DECLINED => 'declined',
                FormSubmissionParticipant::DECISION_CHANGES_REQUESTED => 'changes_requested',
                default => 'success',
            },
            'flow_completed' => $advanced['completed'],
        ];
    }

    /**
     * Re-render the submission PDF now that the chain has moved.
     *
     * Queued rather than rendered inline: this runs in a signer's request, and
     * headless Chromium belongs on the queue worker that is sized for it.
     */
    private function queuePdfRefresh(int $submissionId): void
    {
        $submission = FormSubmission::find($submissionId);
        $form = $submission?->form;

        if ($form !== null && GenerateSubmissionPdfJob::isEnabledFor($form, $submission)) {
            GenerateSubmissionPdfJob::dispatch($submissionId);
        }
    }


    /**
     * Whether this signer is asked for a company stamp under their signature:
     * 'off', 'optional' or 'required'.
     *
     * Snapshotted from the step when the round began. Off when the form's
     * owner is no longer on a plan with the feature, so a round already in
     * flight carries on as an ordinary signature.
     */
    private static function stampMode(FormSubmissionParticipant $participant, ?FormSubmission $submission): string
    {
        if ($participant->action !== FormSigningStep::ACTION_SIGN) {
            return SignatureStamps::MODE_OFF;
        }
        $mode = SignatureStamps::normalizeMode($participant->meta['stamp_mode'] ?? null);
        $form = $submission?->form;

        return $mode !== SignatureStamps::MODE_OFF && $form !== null && SignatureStamps::entitled($form)
            ? $mode
            : SignatureStamps::MODE_OFF;
    }

    /**
     * Draw and store a signer's stamp and signature layers.
     *
     * The composite replaces the posted signature, so what is kept is drawn
     * by the server from the re-encoded layers rather than taken from the
     * browser. A typed name stays typed: the stamp is kept beside it.
     *
     * @param  array<string,mixed>  $entry  the output of {@see SignatureStamps::parse()}
     * @return array{signature: ?string, record: array<string,mixed>}|null
     */
    private function storeStamp(?Form $form, array $entry, ?string $signature): ?array
    {
        if ($form === null) {
            return null;
        }

        try {
            $typed = $signature !== null && str_starts_with($signature, 'typed:');
            $rendered = null;
            $composite = null;
            // Kept in the participant's row, so drawn narrower until it fits
            // the size the signing page accepts for a signature.
            foreach ([SignatureStamps::COMPOSITE_WIDTH, 1000, 800, 640] as $width) {
                $rendered = SignatureStamps::render($entry, $width);
                $composite = 'data:image/png;base64,' . base64_encode($rendered['composite']);
                if (strlen($composite) <= 500000) {
                    break;
                }
            }
            $files = SignatureStamps::store($form, $rendered, false);
        } catch (\Throwable $e) {
            Log::error('Could not store a signer\'s stamp', ['form_id' => $form->id, 'error' => $e->getMessage()]);

            return null;
        }
        if ($files === null) {
            return null;
        }

        $record = SignatureStamps::record($entry, $rendered, $files);
        if ($typed) {
            unset($record['composite_sha256']);
        }

        return [
            'signature' => $typed ? $signature : $composite,
            'record' => $record,
        ];
    }

    private function requiresIdentityVerification(FormSubmissionParticipant $participant): bool
    {
        return (bool) ($participant->meta['requires_identity_verification'] ?? false);
    }

    /**
     * Whether this signer must state who they are before deciding: they share
     * a mailbox with another signer of this document, and a copy recipient
     * decides nothing.
     */
    private static function requiresIdentityStatement(FormSubmissionParticipant $participant): bool
    {
        return $participant->action !== FormSigningStep::ACTION_CC && self::sharesEmail($participant);
    }

    /**
     * Enough of the address to recognise, not enough to learn.
     */
    private static function maskEmail(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', $email, 2), 2, '');

        $visible = mb_substr($local, 0, 1);

        return $visible . str_repeat('*', max(mb_strlen($local) - 1, 1)) . '@' . $domain;
    }

    /**
     * Last two digits only, matching how a delivered message is recorded in the
     * signing audit — the signer recognises their own number from them, and
     * nobody who has intercepted the page learns one they did not already have.
     */
    private static function maskPhone(?string $phone): ?string
    {
        if (blank($phone)) {
            return null;
        }

        $parsed = PhoneNumber::parse((string) $phone);

        return $parsed instanceof PhoneNumber ? $parsed->masked() : null;
    }

    private function state(ParticipantAccess $access): array
    {
        $stampMode = $access->participant === null
            ? SignatureStamps::MODE_OFF
            : self::stampMode($access->participant, $access->submission);

        return [
            'state' => $access->state,
            'participant' => $access->participant === null ? null : [
                'name' => $access->participant->name,
                'label' => $access->participant->label,
                'action' => $access->participant->action,
                'locale' => $access->participant->locale,
                'can_request_changes' => (bool) ($access->participant->meta['can_request_changes'] ?? true),
                'requires_identity_verification' => $this->requiresIdentityVerification($access->participant),
                'identity_verified' => filled($access->participant->meta['identity_verified_at'] ?? null),
                'shared_email' => self::sharesEmail($access->participant),
                'identity_statement_required' => self::requiresIdentityStatement($access->participant),
                // The code will be texted to this signer's own phone rather
                // than sent to the mailbox they share, so the page explains
                // where to look before they ask for it.
                'code_by_phone' => $this->requiresIdentityVerification($access->participant)
                    && self::codeRoute($access->participant)[2],
                // 'optional' or 'required' when this step asks for a company
                // stamp under the signature; null otherwise.
                'stamp' => $stampMode === SignatureStamps::MODE_OFF ? null : $stampMode,
            ],
        ];
    }

    /**
     * What the participant is being asked to sign.
     *
     * Served from the snapshot taken when the flow started, never from the
     * live submission. If it were live, an owner editing the form — or a later
     * signer's correction — would silently change the document under someone
     * who is halfway through reading it.
     */
    private function document(ParticipantAccess $access): array
    {
        $form = $this->participantForm($access->submission, $access->participant);
        \App\Services\Pdf\FormDocumentTemplate::assertConfiguration($form);

        $snapshot = $access->participant->snapshot ?? [];
        $mappedFieldIds = array_column($form->document_template['zones'] ?? [], 'field_id');
        $hasFormSnapshot = isset($access->submission->meta['signing_form_snapshots'][(string) $access->participant->revision]);
        $snapshotFields = $hasFormSnapshot
            ? SigningFlowService::snapshotFieldLabels($form, $snapshot, $mappedFieldIds)
            : $this->typedSnapshotFields($access->participant->meta['snapshot_fields'] ?? [], $form);
        $displayMeta = $hasFormSnapshot ? [] : ($access->submission->meta ?? []);

        return [
            'form_title' => $form?->title,
            'document_template' => \App\Services\Pdf\FormDocumentTemplate::descriptor($form),
            'sender_name' => $form?->creator?->name,
            // Ordered, and under the wording the respondent actually saw. A
            // manager approving a contract should read "סכום", not the field
            // id "amount" — and certainly not in arbitrary order.
            'fields' => collect($snapshotFields)
                ->filter(fn ($field) => array_key_exists($field['id'] ?? '', $snapshot)
                    || in_array($field['id'] ?? '', $mappedFieldIds, true))
                ->map(fn ($field) => $this->documentField($field, $snapshot[$field['id']] ?? null, $form, $displayMeta))
                ->values()
                ->all(),
            'answers' => self::readableAnswers($snapshot, $snapshotFields),
            'content_hash' => $access->participant->content_hash,
            'submitted_at' => optional($access->submission->created_at)->toIso8601String(),
            'routing_order' => $access->participant->routing_order,
        ];
    }

    private function participantForm(FormSubmission $submission, FormSubmissionParticipant $participant): Form
    {
        $liveForm = $submission->form;
        if ($liveForm === null) {
            abort(409, trans('messages.signing.document_evidence_invalid'));
        }

        SigningDocumentPolicy::assertSupported($liveForm);
        $record = $submission->meta['signing_form_snapshots'][(string) $participant->revision] ?? null;
        $context = clone $submission;
        $context->revision = $participant->revision;

        if ($record === null && !($participant->meta['requires_form_snapshot'] ?? false)
            && !SignatureEvidenceIntegrity::requiresFormSnapshot($context)) {
            $legacyForm = clone $liveForm;
            $legacyForm->document_template = null;

            return $legacyForm;
        }

        $answersHash = FormSubmission::computeDocumentHash($participant->snapshot);
        if (!is_array($record)
            || !SignatureEvidenceIntegrity::verifyFormSnapshot($context, $record)
            || ($record['answers_sha256'] ?? null) !== $answersHash
            || $participant->content_hash !== $answersHash
            || ($participant->revision === $submission->revision
                && $answersHash !== FormSubmission::computeDocumentHash($submission->data))) {
            abort(409, trans('messages.signing.document_evidence_invalid'));
        }

        $displayForm = clone $liveForm;
        $displayForm->document_template = null;
        $displayForm->forceFill($record['form']);

        return $displayForm;
    }

    /**
     * The pinned fields, with a render type for any that were pinned without
     * one.
     *
     * A chain that started before the type was recorded would otherwise fall
     * through to "print it as text", which is exactly how a signature filename
     * and a Stripe charge id reach a third party. How to *draw* an answer is
     * not part of the immutable document — the label and the value are, and
     * neither is touched here — so it is safe to resolve from the form as it
     * stands. A question deleted since then stays untyped and is still shown
     * under its pinned label.
     *
     * @param array<int,array<string,mixed>> $snapshotFields
     * @return array<int,array<string,mixed>>
     */
    private function typedSnapshotFields(array $snapshotFields, ?\App\Models\Forms\Form $form): array
    {
        $needsType = collect($snapshotFields)->contains(fn ($field) => ($field['type'] ?? null) === null);

        if (! $needsType || $form === null) {
            return $snapshotFields;
        }

        $liveTypes = [];

        foreach ((array) ($form->properties ?? []) as $block) {
            if (is_array($block) && filled($block['id'] ?? null)) {
                $liveTypes[$block['id']] = SigningFlowService::displayType($block);
            }
        }

        return array_map(
            fn (array $field) => $field + ['type' => $liveTypes[$field['id'] ?? ''] ?? null],
            $snapshotFields
        );
    }

    /**
     * One answer, rendered for somebody who is not the respondent.
     *
     * Stored answers are not display values: an upload is a bare filename on
     * disk, and so is a signature. Handing either of those to the page as text
     * shows a manager `sign_48d3475e-….png` where the document should be —
     * useless to them, and in the signature's case actively misleading, since
     * the thing that matters is *that* it was signed, not what the file is
     * called.
     */
    private function documentField(array $field, mixed $value, ?\App\Models\Forms\Form $form, array $submissionMeta = []): array
    {
        $type = $field['type'] ?? null;

        $base = [
            'id' => $field['id'],
            'label' => $field['label'] ?? $field['id'],
            'type' => $type,
        ];

        // A signature is evidence, not content. The participant is told it was
        // given; the image itself belongs to the certificate and the owner's
        // record, not to a page shown to whoever holds the next link.
        if ($type === 'signature') {
            return $base + ['value' => null, 'signed' => filled($value)];
        }

        // Attachments are part of what is being approved, so they have to be
        // openable — but only through a short-lived signed URL, never a raw
        // storage path.
        if ($type === 'files') {
            return $base + ['value' => null, 'files' => $this->signedFiles($value, $form)];
        }

        // The stored value is a Stripe payment id. It identifies a real
        // charge, and nobody outside the workspace has any business holding
        // one — "paid" is the entire fact a signer needs.
        if ($type === 'payment') {
            return $base + ['value' => null, 'paid' => filled($value)];
        }

        // A repeatable group is a list of objects keyed by child field id.
        // Handed to the page as a value it renders as `[object Object]`, and
        // joined generically it is a run of bare numbers with nothing saying
        // which amount belongs to which line - on a document somebody is about
        // to approve. It is flattened here, against the definitions pinned to
        // the response, so an approver reads the labels the respondent saw.
        if ($type === RepeaterSchema::TYPE) {
            $labels = RepeaterSnapshot::fieldsFor(
                $submissionMeta,
                (string) $field['id'],
                $this->liveProperty($form, (string) $field['id'])
            );

            return $base + ['value' => RepeaterDisplay::block(is_array($value) ? $value : [], $labels)];
        }

        return $base + ['value' => $value];
    }

    /**
     * A field's live definition, for reading an answer whose pinned copy is
     * missing. Null when the owner has since deleted the question.
     *
     * @return array<string,mixed>|null
     */
    private function liveProperty(?\App\Models\Forms\Form $form, string $id): ?array
    {
        foreach ($form?->properties ?? [] as $property) {
            if (is_array($property) && ($property['id'] ?? null) === $id) {
                return $property;
            }
        }

        return null;
    }

    /**
     * Time-boxed links for the attachments on a document.
     *
     * @return array<int,array{name:string,url:string}>
     */
    private function signedFiles(mixed $value, ?\App\Models\Forms\Form $form): array
    {
        if ($form === null || blank($value)) {
            return [];
        }

        $expiresAt = $form->workspace
            ? app(ExternalSubmissionFileLinkPolicy::class)->expiresAt($form->workspace)
            : now()->addHours(ExternalSubmissionFileLinkPolicy::DEFAULT_EXPIRATION_HOURS);

        return collect(is_array($value) ? $value : [$value])
            ->filter(fn ($file) => is_string($file) && $file !== '')
            ->map(fn (string $file) => [
                'name' => $file,
                'url' => URL::publicSignedRoute(
                    'open.forms.submissions.file',
                    [$form->id, FilenameUrlEncoder::encode($file)],
                    $expiresAt
                ),
            ])
            ->values()
            ->all();
    }

    /**
     * The raw snapshot, minus the answers that are meaningless as text.
     *
     * Only a fallback: clients render `fields`. It exists for a chain whose
     * pinned labels are somehow unreadable, where showing the answers under
     * their raw keys still beats showing an empty document — but a filename
     * helps nobody, so uploads and signatures are left out of it entirely.
     *
     * @param array<string,mixed> $snapshot
     * @param array<int,array{id?:string,type?:string|null}> $snapshotFields
     * @return array<string,mixed>
     */
    private static function readableAnswers(array $snapshot, array $snapshotFields): array
    {
        $opaque = [];

        foreach ($snapshotFields as $field) {
            if (in_array($field['type'] ?? null, ['files', 'signature', 'payment'], true)) {
                $opaque[$field['id'] ?? ''] = true;
            }
        }

        return array_diff_key($snapshot, $opaque);
    }
}
