<?php

namespace App\Jobs\Form;

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Http\Controllers\Forms\FormController;
use App\Http\Requests\UploadAssetRequest;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Models\BulkSendRecipient;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionSendKey;
use App\Models\Payments\FormPayment;
use App\Models\User;
use App\Models\Workspace;
use App\Exceptions\SubmissionRevisionException;
use App\Rules\StorageFile;
use App\Service\Audit\RespondentRequest;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\FormAutoIncrementSequence;
use App\Service\Forms\AutoNumber\AutoNumberFormat;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\LogicHiddenAnswers;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Forms\SubmissionAttribution;
use App\Service\Forms\Submissions\PublicSendKey;
use App\Service\Forms\Submissions\SubmissionAnswerMode;
use App\Service\Forms\Submissions\SubmissionAnswerValidator;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionSemanticState;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Payments\FormCapacity;
use App\Service\Payments\PaymentBlock;
use App\Service\Payments\PaymentObligation;
use App\Service\Payments\PaymentObligations;
use App\Service\Plans\PlanPolicy;
use App\Service\Privacy\FormPrivacyPolicy;
use App\Service\Storage\FilenameUrlEncoder;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\StorageFileNameParser;
use App\Service\Storage\WorkspaceStorageService;
use App\Services\AnnualReport\AnnualReportResponseLock;
use App\Services\BatchFill\BatchFillEligibility;
use App\Services\BatchFill\BatchFillFields;
use App\Services\BatchFill\BatchFillItemRef;
use App\Exceptions\BatchFillException;
use App\Models\BatchFill\BatchFillRun;
use App\Models\BatchFill\BatchFillRunItem;
use App\Services\BulkSend\BulkInviteTokenSigner;
use App\Services\BulkSend\InvalidBulkInviteTokenException;
use App\Services\Evidence\Admission\AdmissionDecision;
use App\Services\Evidence\Capture\ProtectedCapture;
use App\Services\Signature\SignatureStamps;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningNotifier;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Jobs\SyncJob;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Stevebauman\Purify\Facades\Purify;

/**
 * Job to store form submissions
 *
 * This job handles the storage of form submissions, including processing of metadata
 * and special field types like files and signatures.
 *
 * The job accepts all data in the submissionData array, including metadata fields:
 * - submission_hash/submission_id: the public UUID of an existing response
 * - expected_form_revision/expected_submission_revision: the reviewed source versions
 * - send_key/send_attempt: the browser's name for this send, and which try of it this is (PublicSendKey)
 * - completion_time: Time in seconds it took to complete the form
 * - is_partial: Whether this is a partial submission (will be stored with STATUS_PARTIAL)
 * - submitter_ip: IP address of the submitter (will be stored in meta if form has IP tracking enabled)
 *   If not specified, submissions are treated as complete by default.
 *
 * These metadata fields will be automatically extracted and removed from the stored form data.
 *
 * For partial submissions:
 * - The submission will be stored with STATUS_PARTIAL
 * - All file uploads and signatures will be processed normally
 * - The submission can later be updated to STATUS_COMPLETED when the user completes the form
 */
class StoreFormSubmissionJob implements ShouldBeEncrypted, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    private const AUTO_INCREMENT_ID_PLACEHOLDER = '__formy_auto_increment_id__';

    public ?int $submissionId = null;

    private ?User $ownerActor = null;
    private ?int $expectedFormRevision = null;
    private ?int $expectedSubmissionRevision = null;
    private ?string $publicIdentifier = null;
    private ?FormSubmission $committed = null;
    private bool $serverMatched = false;
    private bool $materiallyChanged = false;
    private array $publicResultData = [];
    /**
     * Fields whose answers this respondent write leaves out: the respondent's
     * own path hid them or skipped their page (LogicHiddenAnswers). Nothing
     * is stored for them, not even a hidden field's prefill.
     *
     * @var array<string, true>
     */
    private array $droppedFieldIds = [];

    private ?array $formData = null;
    private ?int $completionTime = null;
    private bool $isPartial = false;
    private bool $isClientProvidedSubmissionId = false;
    private ?string $submitterIp = null;
    private ?string $submitterUserAgent = null;
    private array $attribution = [];
    private array $storedMeta = [];
    private ?array $signatureConsent = null;
    private ?array $signatureAuditTrail = null;
    private ?array $signatureIdentity = null;

    /**
     * Stamps signed over ("חתימה וחותמת"), field id => the entry the browser
     * sent. Taken out of the answers so they never become one.
     */
    private ?array $signatureStamps = null;

    /**
     * Stamps stored on this pass, field id => the record kept in
     * `meta.signature_stamps`.
     *
     * @var array<string, array<string, mixed>>
     */
    private array $storedStamps = [];

    /**
     * Formy annual-report remote signing: the signing path and event log the
     * server recorded before this signature, sealed with the rest of the
     * evidence. Set only by AnnualReportSigning through
     * {@see withAnnualReportEvidence()}, never from request input.
     */
    private ?array $annualReportEvidence = null;
    private ?array $annualReportIdentity = null;

    /**
     * Which bulk-send seat this response came from, if any. Not a form field —
     * it is the recipient's invite token, extracted before the answers are
     * stored so it never lands in the persisted `data`.
     */
    private ?string $bulkInviteToken = null;

    private ?string $fillLinkToken = null;

    /**
     * Formy batch fill: the run item this write creates a response for. Set
     * only by {@see forBatchFill()}, never from request input.
     */
    private ?BatchFillItemRef $batchFill = null;

    private ?BatchFillRunItem $batchFillItem = null;

    /**
     * Participants whose turn it is once this submission commits. Populated by
     * initiateSigningFlow(); read after the transaction so invitations are only
     * ever sent for rows that actually landed.
     *
     * @var array<int,\App\Models\Forms\FormSubmissionParticipant>
     */
    private array $dueParticipants = [];

    /**
     * Spreadsheet deliveries recorded by this response, waiting to be handed
     * to the queue once the transaction commits.
     *
     * @var array<int, int>
     */
    private array $pendingSheetsDeliveries = [];

    /** @var array<int, int> Drive integration id => immutable delivery id. */
    private array $pendingDriveDeliveries = [];

    /**
     * Formy payments: what this response owes, when it owes anything.
     * Recorded inside the transaction (PaymentObligations). While it is
     * set, nothing that announces the response runs from here: the Drive
     * and Sheets intents and FormSubmitted wait until the payment is
     * verified (SubmissionCompletion sends them then).
     */
    private ?PaymentObligation $paymentObligation = null;

    /**
     * Formy payments: the payment an edited response is still waiting for,
     * when the edit reached a response its payment has not completed
     * (SubmissionCompletion) yet. Held like a new obligation: the edit
     * announces nothing, and the completion announces the response once,
     * with the answers stored by then.
     */
    private ?FormPayment $awaitedPayment = null;

    /** Whether this request edited a response that was already answered. */
    private bool $responseWasCompleted = false;
    /** The owner moved a running number by hand in this write. */
    private bool $autoNumberCorrected = false;

    /**
     * A public send the browser named, so that a try repeated after a lost
     * reply finds what an earlier try stored ("Repeated sends" in
     * docs/development/submission-revisions.mdx).
     */
    private ?PublicSendKey $sendKey = null;
    /** What earlier tries of this send stored, locked for this write. */
    private ?FormSubmissionSendKey $sendKeyRow = null;
    /** The response an earlier try of this send stored, which this try rewrites. */
    private ?FormSubmission $sendKeyTarget = null;
    /** An earlier try of this send stored a response, and this try left it as it was. */
    private bool $sendKept = false;
    /** ...and that response has been deleted since. */
    private bool $sendSuperseded = false;
    /** ...and someone else has changed that response since this send's last write. */
    private bool $keptChangedSince = false;
    /** The payment the kept response still waits for. */
    private ?PaymentObligation $recalledPayment = null;

    private ?SigningFlowService $signingFlowService = null;
    private ?AdmissionDecision $evidenceDecision = null;
    private ?array $evidenceBindingClaims = null;
    private ?array $evidenceResponse = null;

    /**
     * Create a new job instance.
     *
     * @param Form $form The form being submitted
     * @param array $submissionData Form data including metadata fields (submission_id, completion_time, etc.)
     * @return void
     */
    public function __construct(public Form $form, public array $submissionData)
    {
        $this->expectedFormRevision = FormRevision::parse(
            array_key_exists('expected_form_revision', $submissionData)
                ? $submissionData['expected_form_revision'] : $form->definition_revision,
        );
        if (($submissionData['expected_submission_revision'] ?? null) !== null) {
            $this->expectedSubmissionRevision = SubmissionRevision::parse($submissionData['expected_submission_revision']);
        }
    }

    public static function forOwner(
        User $actor,
        FormSubmission $target,
        int $expectedFormRevision,
        int $expectedSubmissionRevision,
        array $answers,
    ): self {
        $job = new self($target->form, array_replace($answers, [
            'expected_form_revision' => $expectedFormRevision,
            'expected_submission_revision' => $expectedSubmissionRevision,
        ]));
        $job->ownerActor = $actor;
        $job->submissionId = $target->id;
        $job->isClientProvidedSubmissionId = true;

        return $job;
    }

    /**
     * Formy batch fill: a new response the owner creates from one row of a
     * saved list.
     *
     * The owner is the actor, under the same form-revision lock as an owner
     * edit, so the response is written against the form they reviewed and the
     * audit trail names them. The answers are read the way a respondent's are:
     * a field the row's own logic hides keeps no answer and a required field
     * is required only when it shows, because a batch fill stands in for the
     * respondent filling the form in, not for the owner correcting a response.
     */
    public static function forBatchFill(
        User $actor,
        Form $form,
        int $expectedFormRevision,
        array $answers,
        BatchFillItemRef $ref,
    ): self {
        $job = new self($form, array_replace($answers, [
            'expected_form_revision' => $expectedFormRevision,
        ]));
        $job->ownerActor = $actor;
        $job->batchFill = $ref;

        return $job;
    }

    public function committedSubmission(): FormSubmission
    {
        return $this->committed ?? throw new \LogicException('The response has not committed.');
    }

    public function matchedExistingSubmission(): bool
    {
        return $this->serverMatched;
    }

    /**
     * What the committed response owes, when it owes a payment: a new
     * obligation, or the one a kept response is still waiting for.
     */
    public function paymentObligation(): ?PaymentObligation
    {
        return $this->paymentObligation ?? $this->recalledPayment;
    }

    /** An earlier try of this send had already stored the response this request answers with. */
    public function keptEarlierSend(): bool
    {
        return $this->sendKept;
    }

    public function publicResultData(): array
    {
        return $this->serverMatched ? $this->publicResultData : ($this->formData ?? []);
    }

    public function publicAcknowledgement(): array
    {
        if ($this->sendSuperseded) {
            // An earlier try stored it, and it has been deleted since.
            return [
                'processing_status' => 'accepted',
                'form_revision' => $this->expectedFormRevision,
                'send_kept' => true,
            ];
        }
        $submission = $this->committedSubmission();
        $result = [
            'processing_status' => 'saved',
            'submission_target' => $this->serverMatched ? 'matched' : 'explicit',
            'submission_status' => $submission->status,
            'form_revision' => $this->expectedFormRevision,
        ] + ($this->sendKept ? ['send_kept' => true] : []);
        if ($this->serverMatched) {
            return $result;
        }
        // A kept response someone changed since is reported at the revision
        // this send left, so the sender's next edit meets their change as a
        // conflict instead of overwriting what it never saw.
        $revision = $this->keptChangedSince
            ? (int) $this->sendKeyRow->result_revision
            : (int) $submission->submission_revision;

        return array_merge($result, [
            'submission_id' => $submission->public_id,
            'submission_hash' => $submission->public_id,
            'submission_revision' => $revision,
            'etag' => SubmissionRevision::publicEtag($submission, $revision),
            // A signed response is not offered for editing it cannot take.
            'submission_editable' => ! $submission->isSignedForRespondent(),
        ]);
    }

    /**
     * Whether the reply may offer the stored response as it is now (the
     * thank-you page's PDF). Not when this send was kept and someone else
     * changed its response since: that change is not this sender's to see.
     */
    public function mayShowStoredResponse(): bool
    {
        return ! $this->keptChangedSince;
    }

    /**
     * Seal the annual-report signing path into this signature's evidence, and
     * the verification the server itself recorded as its identity record.
     */
    public function withAnnualReportEvidence(array $evidence, ?array $identity = null): self
    {
        $this->annualReportEvidence = $evidence;
        $this->annualReportIdentity = $identity;

        return $this;
    }

    public function withProtectedEvidence(AdmissionDecision $decision, array $bindingClaims): self
    {
        $this->evidenceDecision = $decision;
        $this->evidenceBindingClaims = $bindingClaims;

        return $this;
    }

    public function getEvidenceResponse(): ?array
    {
        return $this->evidenceResponse;
    }

    /**
     * Execute the job.
     *
     * A respondent's own answer runs inside RespondentRequest, so nothing it
     * writes to the audit trail names the account their browser is signed in
     * to. An owner's replacement keeps its actor.
     *
     * @return void
     */
    public function handle()
    {
        if ($this->ownerActor === null) {
            RespondentRequest::run(fn () => $this->process());

            return;
        }

        $this->process();
    }

    private function process(): void
    {
        if ($this->expectedFormRevision === null) {
            throw new \App\Exceptions\FormRevisionException('form_revision_required', 428);
        }
        $input = $this->submissionData;
        $targetId = $this->submissionId;
        try {
            $this->extractMetadata();

            $store = function (Form $form): void {
                $this->form = $form;
                if ($this->ownerActor === null) {
                    if (FormCapacity::countsPlaces($form)) {
                        // Counted again under the form's lock: the last
                        // place must not be sold twice from a stale count.
                        FormCapacity::forget($form);
                    }
                    Gate::forUser(null)->authorize('answer', $form);
                    if ($this->isPartial && !$form->acceptsPartialDrafts()) {
                        abort(403, trans('messages.public_form.editable_submission_forbidden'));
                    }
                }
                if ($this->batchFill !== null) {
                    $this->admitBatchFill($form);
                }
                $submission = $this->prepareSubmissionAnswers($form);
                $wasCompleted = $this->persistSubmissionAnswers($submission);
                $this->responseWasCompleted = $wasCompleted;
                if (! $this->isPartial && $submission !== null && ! $wasCompleted && ! $submission->wasRecentlyCreated) {
                    // A saved draft is sent: its emailed links have done their job.
                    \App\Service\Forms\SaveForLater\ResumeLinks::closeForSentDraft((int) $submission->id);
                }
                if (!$this->materiallyChanged) {
                    $this->initiateSigningFlow();
                    $this->recallProtectedEvidence();
                    $this->captureCommittedSubmission();
                    $this->recordSendKey();
                    return;
                }
                if (! $this->isPartial && ! $wasCompleted) {
                    DB::table('form_email_events')->insertOrIgnore([
                        'form_id' => $this->form->id,
                        'event_key' => 'form.first_submission',
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
                $this->attributeBulkInvite();
                $this->attributeBatchFill();
                $this->attributeFillLink();
                $this->initiateSigningFlow();
                $this->recordPaymentObligation($form, $wasCompleted);
                $this->recordAwaitedPayment($wasCompleted);
                if ($this->paymentObligation === null && $this->awaitedPayment === null) {
                    $this->registerDriveDeliveries($wasCompleted);
                    $this->registerSheetsDeliveries($wasCompleted);
                }
                $this->captureProtectedEvidence();
                $this->captureCommittedSubmission();
                $this->recordSendKey();
            };

            if ($this->ownerActor !== null) {
                if ($this->job !== null && !$this->job instanceof SyncJob) {
                    throw new \LogicException('Owner response replacements must execute synchronously.');
                }
                app(FormDefinitionOperations::class)->locked(
                    $this->ownerActor,
                    $this->form,
                    $this->expectedFormRevision,
                    $store,
                );
            } else {
                $write = fn () => DB::transaction(function () use ($store): void {
                    $workspace = Workspace::whereKey($this->form->workspace_id)->lockForUpdate()->firstOrFail();
                    $form = Form::whereKey($this->form->id)->where('workspace_id', $workspace->id)->lockForUpdate()->firstOrFail();
                    $form->setRelation('workspace', $workspace);
                    FormRevision::check($form, $this->expectedFormRevision);
                    if ($this->job !== null && !$this->job instanceof SyncJob
                        && ($this->publicIdentifier !== null || $this->isPartial || !empty($form->database_fields_update))) {
                        throw new \LogicException('Mutable response intents must execute synchronously.');
                    }
                    if (! $this->admitSendKey($form)) {
                        return;
                    }
                    if ($this->fillLinkToken === null) {
                        $store($form);

                        return;
                    }
                    // A personal fill link sent while the workspace could send
                    // it (or a free test before the Fireberry trial) always
                    // completes: its document was reserved, or is not metered,
                    // at send time. Decided here, under the link's row lock and
                    // the workspace's: of two answers to one link only the one
                    // that completes it skips the signed quota, and any other
                    // (admitted at the door as exempt) meets it now.
                    if (\App\Service\Forms\FillLinks\FillLinkSubmissions::quotaExemptLocked($form, $this->fillLinkToken)) {
                        \App\Service\Plans\PlanPolicy::withoutSignedQuota(fn () => $store($form));

                        return;
                    }
                    if (! $this->isPartial) {
                        $documents = \App\Services\Signing\SigningFlowService::meteredDocumentCount(
                            $form,
                            \App\Models\Forms\FormSubmission::dataContainsSignature($form, $this->submissionData),
                            $this->submissionData,
                        );
                        if ($documents > 0) {
                            \App\Service\Plans\PlanPolicy::assertCanSubmitSigned($workspace, $documents);
                        }
                    }
                    $store($form);
                });
                $write();
            }
        } catch (\Throwable $exception) {
            $this->submissionData = $input;
            $this->submissionId = $targetId;
            $this->committed = null;
            $this->serverMatched = false;
            $this->materiallyChanged = false;
            $this->publicIdentifier = null;
            $this->publicResultData = [];
            $this->droppedFieldIds = [];
            $this->formData = null;
            $this->storedMeta = [];
            $this->dueParticipants = [];
            $this->pendingDriveDeliveries = [];
            $this->pendingSheetsDeliveries = [];
            $this->responseWasCompleted = false;
            $this->autoNumberCorrected = false;
            $this->evidenceResponse = null;
            $this->batchFillItem = null;
            $this->paymentObligation = null;
            $this->awaitedPayment = null;
            $this->sendKey = null;
            $this->sendKeyRow = null;
            $this->sendKeyTarget = null;
            $this->sendKept = false;
            $this->sendSuperseded = false;
            $this->keptChangedSince = false;
            $this->recalledPayment = null;
            throw $exception;
        }

        if (!$this->materiallyChanged) {
            $this->dispatchSigningInvitations();
            return;
        }

        $this->formData['submission_id'] = $this->submissionId;
        if ($this->paymentObligation !== null) {
            // Held for its payment: the place it takes counts from now, and
            // the response is announced once the payment is verified.
            FormCapacity::forget($this->form);
            SubmissionAwaitingPayment::dispatch($this->form, $this->committedSubmission(), $this->paymentObligation->payment);
            $this->dispatchSigningInvitations();

            return;
        }
        if ($this->awaitedPayment !== null) {
            // An edit of a response still held for its payment: it was never
            // announced, so its edit is not either.
            SubmissionAwaitingPayment::dispatch($this->form, $this->committedSubmission(), $this->awaitedPayment);
            $this->dispatchSigningInvitations();

            return;
        }
        if (!$this->isPartial) {
            FormSubmitted::dispatch($this->form, $this->formData, $this->storedMeta, [
                'version' => 1,
                'drive_delivery_ids' => $this->pendingDriveDeliveries,
            ] + ($this->batchFill === null ? [] : [
                'batch_fill' => [
                    'run' => $this->batchFill->runUuid,
                    'suppress' => $this->batchFill->suppress,
                ],
            ]), $this->responseWasCompleted, $this->serverMatched);
        }

        $this->dispatchDriveDeliveries();
        $this->dispatchSheetsDeliveries();
        $this->dispatchSigningInvitations();
    }

    private function prepareSubmissionAnswers(Form $form): ?FormSubmission
    {
        $submission = $this->resolveLockedSubmission();
        $this->submissionData = (new SubmissionAnswerValidator(
            $form,
            $this->submissionData,
            $submission?->data ?? [],
            $this->isPartial ? SubmissionAnswerMode::Partial : SubmissionAnswerMode::Complete,
            $submission?->id,
            ownerEdit: $this->ownerEdits(),
            signatureStamps: $this->signatureStamps ?? [],
            stampsApply: $this->ownerActor === null && $this->batchFill === null,
        ))->validate();
        $this->publicResultData = $this->submissionData;
        // A response an earlier try of this send stored is matched again: if
        // the answers now match another record, the send updates that record,
        // as its first try would have.
        $keyed = $this->sendKeyTarget !== null && $this->publicIdentifier === null;
        if ($keyed && $this->sendKeyRow->matched) {
            // Checked against the record, these answers could carry back what
            // it holds; the reply reads them as the first try's did.
            $this->publicResultData = $this->ownAnswers();
        }
        if (($submission === null || $keyed) && $this->batchFill === null
            && ($recordToUpdate = $this->resolveRecordToUpdate($this->submissionData, $keyed))
            && $recordToUpdate !== $submission?->id) {
            $submission = $form->submissions()->lockForUpdate()->findOrFail($recordToUpdate);
            $this->serverMatched = true;
            $this->isClientProvidedSubmissionId = false;
            $this->submissionId = $submission->id;
            $this->submissionData = (new SubmissionAnswerValidator(
                $form,
                $this->submissionData,
                $submission->data ?? [],
                $this->isPartial ? SubmissionAnswerMode::Partial : SubmissionAnswerMode::Complete,
                $submission->id,
                ownerEdit: $this->ownerEdits(),
                signatureStamps: $this->signatureStamps ?? [],
                stampsApply: $this->ownerActor === null && $this->batchFill === null,
            ))->validate();
        }
        if ($submission && $this->isPartial && $submission->status === FormSubmission::STATUS_COMPLETED) {
            throw ValidationException::withMessages(['is_partial' => trans('messages.form_submission.completed_draft_forbidden')]);
        }
        if ($workspace = $form->workspace) {
            $incomingBytes = WorkspaceStorageService::incomingSubmissionBytes($this->form, $this->submissionData)
                + ($this->appliesSignatureStamps() ? SignatureStamps::incomingBytes($this->signatureStamps) : 0);
            if ($incomingBytes > 0) {
                PlanPolicy::assertCanStoreFile($workspace, $incomingBytes);
            }
        }

        $this->validateTemporaryUploads();
        $this->formData = $this->getFormData($submission);
        \App\Services\Signing\SigningDocumentPolicy::assertSubmissionAllowed(
            $this->form,
            $this->formData,
            $this->isPartial,
        );

        return $submission;
    }

    /** Returns the completion state observed immediately before the answer save. */
    private function persistSubmissionAnswers(?FormSubmission $submission): bool
    {
        $computedKeys = $this->applyComputedFields($this->formData);
        $this->addHiddenPrefills($this->formData, $computedKeys);
        $this->resolveAutoIncrementIds($this->formData, $submission);
        // Re-run after hidden prefills so any prefilled inputs feed the
        // resolver. The final pass is authoritative; capture its keys for
        // the integrity snapshot persisted alongside the submission.
        $computedKeys = $this->applyComputedFields($this->formData);
        if ($submission !== null && $this->sendKeyTarget?->is($submission)
            && self::sameAnswers($submission->data ?? [], $this->formData)) {
            // A repeat of a send that sends what its earlier try stored. A
            // new send leaves an unanswered field out and a repeat writes it
            // as null, which mean the same: the stored answers stay, so the
            // repeat bumps no revision and announces nothing.
            $this->formData = $submission->data ?? [];
        }
        $wasCompleted = $submission?->status === FormSubmission::STATUS_COMPLETED;
        $this->storeSubmission($this->formData, $computedKeys, $submission);
        if ($this->autoNumberCorrected) {
            // A number the series did not issue: the next one it issues
            // checks the stored responses again (AutoNumberSeries).
            DB::table('forms')->where('id', $this->form->id)->update(['auto_increment_state' => null]);
        }

        return $wasCompleted;
    }

    private function resolveLockedSubmission(): ?FormSubmission
    {
        if ($this->batchFill !== null) {
            return null;
        }
        if ($this->ownerActor !== null) {
            $submission = $this->form->submissions()->lockForUpdate()->findOrFail($this->submissionId);
            $submission->setRelation('form', $this->form);
            Gate::forUser($this->ownerActor)->authorize('update', $submission);
            AnnualReportResponseLock::assertEditable($submission);
            SubmissionRevision::check($submission, $this->expectedSubmissionRevision
                ?? throw new SubmissionRevisionException('submission_revision_required', 428));
            if ($submission->hasProtectedEvidence()) {
                abort(423, trans('evidence.errors.response_locked'));
            }
            if ($submission->isLockedForOwnerEdits()) {
                abort(423, trans('messages.form_submission.signing_flow_locked'));
            }

            return $submission;
        }
        if ($this->publicIdentifier === null) {
            if ($this->submissionId !== null || $this->expectedSubmissionRevision !== null) {
                throw new SubmissionRevisionException('submission_revision_invalid', 422);
            }
            if ($this->sendKeyTarget !== null) {
                // A new response whose earlier try was stored: this try
                // replaces its answers (admitSendKey() checked it can).
                $this->submissionId = $this->sendKeyTarget->id;
                $this->serverMatched = $this->sendKeyRow->matched;
                $this->isClientProvidedSubmissionId = ! $this->sendKeyRow->matched;

                return $this->sendKeyTarget;
            }

            return null;
        }
        $submission = $this->form->submissions()->where('public_id', $this->publicIdentifier)->lockForUpdate()->firstOrFail();
        if ($this->sendKeyTarget !== null && $this->sendKeyTarget->is($submission)) {
            // An edit whose earlier try was stored. admitSendKey() checked it
            // as an edit is checked; its revision is checked against the one
            // the edit was made on, which the earlier try moved on from.
            if ($this->expectedSubmissionRevision !== $this->sendKeyRow->base_revision) {
                SubmissionRevision::check($submission, $this->expectedSubmissionRevision
                    ?? throw new SubmissionRevisionException('submission_revision_required', 428));
            }
            $submission->setRelation('form', $this->form);
            $this->submissionId = $submission->id;
            $this->isClientProvidedSubmissionId = true;

            return $submission;
        }
        $canEdit = $this->form->editable_submissions && $this->form->hasFeature('editable_submissions');
        $canResume = $this->form->acceptsPartialDrafts()
            && $submission->status === FormSubmission::STATUS_PARTIAL;
        if (!$canEdit && !$canResume) {
            abort(403, trans('messages.public_form.editable_submission_forbidden'));
        }
        if ($submission->hasProtectedEvidence()) {
            abort(403, trans('evidence.errors.response_locked'));
        }
        if ($submission->isLockedForExternalWrites()) {
            abort(403, trans('messages.public_form.signing_flow_locked'));
        }
        if ($submission->isSignedForRespondent()) {
            abort(FormSubmission::signedRespondentEditRefusal($this->form));
        }
        SubmissionRevision::check($submission, $this->expectedSubmissionRevision
            ?? throw new SubmissionRevisionException('submission_revision_required', 428));
        $this->submissionId = $submission->id;
        $this->isClientProvidedSubmissionId = true;

        return $submission;
    }

    private function captureCommittedSubmission(): void
    {
        $this->committed = $this->form->submissions()->with('participants')->whereKey($this->submissionId)
            ->firstOrFail()->setRelation('form', $this->form);
    }

    /**
     * A repeated try of a send ("Repeated sends" in
     * docs/development/submission-revisions.mdx). False when there is nothing
     * to write: this request is answered with the response an earlier try
     * stored, unchanged.
     *
     * Runs under the form's row lock, which every public write takes first,
     * so two tries of one send are decided one after the other.
     */
    private function admitSendKey(Form $form): bool
    {
        if ($this->sendKey === null) {
            return true;
        }
        $this->form = $form;
        $this->sendKeyRow = FormSubmissionSendKey::query()
            ->where('form_id', $form->id)
            ->where('send_key', $this->sendKey->key)
            ->lockForUpdate()
            ->first();
        if ($this->sendKeyRow === null) {
            return true;
        }
        $landed = $this->sendKeyRow->form_submission_id === null ? null
            : $form->submissions()->whereKey($this->sendKeyRow->form_submission_id)->lockForUpdate()->first();
        if ($this->sendKey->attempt <= $this->sendKeyRow->attempt) {
            // An earlier try that arrives after a later one (a queued first
            // try, a request the network held back): the later one decided.
            return $this->keepLanded($landed);
        }
        if ($landed === null) {
            // Deleted since its earlier try stored it: this try sends anew.
            return true;
        }
        if ($this->publicIdentifier !== null && $this->publicIdentifier !== $landed->public_id) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }
        if (! $this->landedTakesThisSend($form, $landed)) {
            return $this->keepLanded($landed);
        }
        $landed->setRelation('form', $form);
        $this->sendKeyTarget = $landed;

        return true;
    }

    /**
     * Whether this try may replace the answers an earlier try stored. It may
     * when its respondent could still have changed them then: nobody else has
     * since, the form still takes answers, the response is not locked or
     * signed, and it is not a payment form's response that may already owe
     * or have paid (one response is one payment; PaymentFormConflicts).
     */
    private function landedTakesThisSend(Form $form, FormSubmission $landed): bool
    {
        if ((int) $landed->submission_revision !== (int) $this->sendKeyRow->result_revision) {
            if ($this->publicIdentifier !== null) {
                // An edit that someone else's edit overtook: a real conflict.
                throw new SubmissionRevisionException('submission_revision_conflict', 412);
            }

            return false;
        }
        FormCapacity::forget($form);
        if (! Gate::forUser(null)->allows('answer', $form)) {
            return false;
        }
        if ($landed->hasProtectedEvidence() || $landed->isLockedForExternalWrites() || $landed->isSignedForRespondent()) {
            return false;
        }
        if ($this->isPartial && $landed->status === FormSubmission::STATUS_COMPLETED) {
            return false;
        }

        return ! PaymentBlock::formHasBlock($form)
            || ($landed->status !== FormSubmission::STATUS_COMPLETED
                && ! FormPayment::query()->where('form_submission_id', $landed->id)->exists());
    }

    /**
     * Answer with the response an earlier try stored, unchanged. The reply
     * tells this sender no more than its first try's reply did: a matched
     * record holds other people's answers, and a response someone changed
     * since holds their changes, so either is answered from this try's own
     * answers and at the revision this send left.
     */
    private function keepLanded(?FormSubmission $landed): bool
    {
        $this->sendKeyRow->attempt = max($this->sendKeyRow->attempt, $this->sendKey->attempt);
        $this->sendKeyRow->save();
        $this->sendKept = true;
        if ($landed === null) {
            $this->sendSuperseded = true;

            return false;
        }
        $landed->setRelation('form', $this->form);
        $this->submissionId = $landed->id;
        $this->serverMatched = $this->sendKeyRow->matched;
        $this->keptChangedSince = (int) $landed->submission_revision !== (int) $this->sendKeyRow->result_revision;
        if ($this->serverMatched || $this->keptChangedSince) {
            $this->publicResultData = $this->formData = $this->ownAnswers();
        } else {
            // Exactly what this send stored, generated values included.
            $this->publicResultData = $this->formData = $landed->data ?? [];
        }
        $this->recallProtectedEvidence();
        $this->recallOwedPayment($landed);
        $this->captureCommittedSubmission();

        return false;
    }

    /**
     * This try's own answers, as a first try's reply carries them (the
     * redirect and the ending are chosen from these): checked as a new
     * response's would be against no stored answers. Where that check no
     * longer passes (a unique answer now taken by the stored response
     * itself), its prepared answers, with the server's own computed and rule
     * values, for the form's own fields only.
     */
    private function ownAnswers(): array
    {
        $answers = new SubmissionAnswerValidator(
            $this->form,
            $this->submissionData,
            [],
            $this->isPartial ? SubmissionAnswerMode::Partial : SubmissionAnswerMode::Complete,
            signatureStamps: $this->signatureStamps ?? [],
            stampsApply: $this->ownerActor === null && $this->batchFill === null,
        );
        try {
            return $answers->validate();
        } catch (ValidationException) {
            $fieldIds = array_filter(array_column((array) $this->form->properties, 'id'), 'is_string');

            return array_intersect_key($answers->all(), array_flip($fieldIds));
        }
    }

    /**
     * The payment page the earlier try's reply would have sent the payer to,
     * while it can still be paid. Nothing new is charged or created.
     */
    private function recallOwedPayment(FormSubmission $landed): void
    {
        $payment = FormPayment::query()->where('form_submission_id', $landed->id)->latest('id')->first();
        if ($payment?->isPayable() && is_string($payment->resume_token) && $payment->resume_token !== '') {
            $this->recalledPayment = new PaymentObligation($payment, $payment->resume_token);
        }
    }

    /** Remember what this try stored, for a later try of the same send. */
    private function recordSendKey(): void
    {
        if ($this->sendKey === null || $this->committed === null) {
            return;
        }
        $row = $this->sendKeyRow ?? new FormSubmissionSendKey([
            'form_id' => $this->form->id,
            'send_key' => $this->sendKey->key,
        ]);
        if (! $row->exists) {
            // An edit is made on the revision its respondent reviewed.
            $row->base_revision = $this->publicIdentifier !== null ? $this->expectedSubmissionRevision : null;
        }
        $row->form_submission_id = $this->committed->id;
        $row->matched = $this->serverMatched;
        $row->attempt = max((int) $row->attempt, $this->sendKey->attempt);
        $row->result_revision = (int) $this->committed->submission_revision;
        $row->save();
        $this->sendKeyRow = $row;
    }

    /**
     * Formy payments: record what this response owes, in the transaction
     * that stores it, so a response that owes money never exists without
     * its obligation.
     *
     * Only a respondent's own first completion owes: an owner's edit or new
     * response, a batch fill, a draft and an annual-report signature never
     * do. A refusal (the form cannot take the payment right now, or the
     * amount is outside what can be charged) rolls the response back.
     */
    private function recordPaymentObligation(Form $form, bool $wasCompleted): void
    {
        if ($this->ownerActor !== null || $this->batchFill !== null || $this->isPartial || $wasCompleted
            || $this->serverMatched || $this->annualReportEvidence !== null
            || !PaymentBlock::formHasBlock($form)) {
            return;
        }

        $this->paymentObligation = app(PaymentObligations::class)->createFor(
            $form,
            $form->submissions()->whereKey($this->submissionId)->firstOrFail(),
            $this->formData ?? [],
        );
    }

    /**
     * Formy payments: an edit of a response whose payment has not completed
     * it is held too. That response was never announced, so whoever edits
     * it (an owner's correction from the dashboard, usually) announces
     * nothing: no FormSubmitted, no Drive or Sheets intent. The completion
     * reads the stored response when it runs, so it announces the edit.
     *
     * Once the completion has claimed the payment, an edit is announced as
     * an update, as on any form. Only the completion sets
     * completion_dispatched_at, and only for a paid payment, so a response
     * whose payment expired or was cancelled stays unannounced.
     */
    private function recordAwaitedPayment(bool $wasCompleted): void
    {
        if (!$wasCompleted || $this->paymentObligation !== null) {
            return;
        }

        $this->awaitedPayment = FormPayment::query()
            ->where('form_submission_id', $this->submissionId)
            ->whereNull('completion_dispatched_at')
            ->first();
    }

    /**
     * Record, inside this transaction, that this response owes rows to any
     * spreadsheet connection that writes one row per line item.
     *
     * Placed here rather than in a listener for one reason: `$wasCompleted` is
     * only knowable under the row lock. A listener running afterwards sees a
     * completed response and cannot tell a first completion from an edit, and
     * would deliver an edited response as though it were new — three rows
     * becoming six.
     *
     * The intent has to be durable before anything reaches Google, because a
     * spreadsheet append has no idempotency key and cannot be taken back. If
     * recording it fails, the response is rolled back with it: accepting an
     * answer whose delivery was silently dropped is the worse outcome, since
     * nothing afterwards would ever notice it was missing.
     */
    private function registerSheetsDeliveries(bool $wasCompleted): void
    {
        $this->pendingSheetsDeliveries = app(SheetsDeliveryRegistrar::class)->register(
            $this->form,
            $this->formData ?? [],
            $this->submissionId,
            $wasCompleted,
            $this->isPartial,
            $this->storedMeta,
        );
    }

    private function registerDriveDeliveries(bool $wasCompleted): void
    {
        $this->pendingDriveDeliveries = app(DriveDeliveryRegistrar::class)->register(
            $this->form,
            $this->formData ?? [],
            $this->submissionId,
            $wasCompleted,
            $this->isPartial,
            $this->storedMeta,
        );
    }

    private function dispatchDriveDeliveries(): void
    {
        foreach ($this->pendingDriveDeliveries as $deliveryId) {
            DeliverDriveSubmissionJob::dispatch($deliveryId)->afterCommit();
        }
        $this->pendingDriveDeliveries = [];
    }

    /**
     * Hand the recorded deliveries to the queue, after the commit.
     *
     * Dispatching inside the transaction would let a worker claim a row the
     * database does not have yet, find nothing, and return — leaving a
     * delivery that only the scheduled sweep would ever pick up.
     */
    private function dispatchSheetsDeliveries(): void
    {
        foreach ($this->pendingSheetsDeliveries as $deliveryId) {
            DeliverSheetsItemRowsJob::dispatch($deliveryId);
        }

        $this->pendingSheetsDeliveries = [];
    }

    /**
     * Hand the first group of signers their links, after the submission has
     * committed. Dispatching inside the transaction would let a queue worker
     * pick the mail up before the commit lands, handing a signer a link to a
     * row the database does not yet have.
     */
    private function dispatchSigningInvitations(): void
    {
        if ($this->dueParticipants === []) {
            return;
        }

        SigningNotifier::make()->inviteGroup($this->dueParticipants, $this->form);

        Log::info('signing.flow.initiated', [
            'form_id' => $this->form->id,
            'submission_id' => $this->submissionId,
            'participants' => array_map(fn ($p) => $p->id, $this->dueParticipants),
            'routing_order' => $this->dueParticipants[0]->routing_order,
        ]);
    }

    /**
     * Extract metadata from submission data
     *
     * This method extracts and removes metadata fields from the submission data:
     * - submission_id
     * - completion_time
     * - is_partial
     * - submitter_ip
     */
    private function extractMetadata(): void
    {
        unset($this->submissionData['expected_form_revision'], $this->submissionData['expected_submission_revision']);
        if ($this->ownerActor === null && $this->batchFill === null) {
            $this->sendKey = PublicSendKey::fromInput(
                $this->submissionData['send_key'] ?? null,
                $this->submissionData['send_attempt'] ?? null,
            );
        }
        unset($this->submissionData['send_key'], $this->submissionData['send_attempt']);
        if ($this->ownerActor === null) {
            $identifier = $this->submissionData['submission_hash'] ?? $this->submissionData['submission_id'] ?? null;
            if ($identifier !== null && (!is_string($identifier) || !Str::isUuid($identifier))) {
                throw new SubmissionRevisionException('submission_revision_invalid', 422);
            }
            $this->publicIdentifier = $identifier;
        }
        unset($this->submissionData['submission_hash'], $this->submissionData['submission_id']);
        // Campaign attribution never belongs in `data`: it is not an answer,
        // and a form field could legitimately be named `utm_source`.
        //
        // A protective privacy preset discards it entirely rather than storing
        // it. Attribution is the one identifier the privacy document had to
        // volunteer as surviving the IP toggle, because it rides in on the
        // link the respondent clicked rather than being collected from them —
        // so a preset that left it in place would contradict its own notice.
        // `unset` still runs either way: the key must leave `data` whether or
        // not it is kept.
        $this->attribution = FormPrivacyPolicy::isProtected($this->form)
            ? []
            : SubmissionAttribution::sanitize($this->submissionData['tracking_parameters'] ?? null);
        unset($this->submissionData['tracking_parameters']);

        if (isset($this->submissionData['completion_time'])) {
            $this->completionTime = $this->submissionData['completion_time'];
            unset($this->submissionData['completion_time']);
        }
        if (isset($this->submissionData['is_partial'])) {
            $this->isPartial = (bool)$this->submissionData['is_partial'];
            unset($this->submissionData['is_partial']);
        }
        if (isset($this->submissionData['submitter_ip'])) {
            $this->submitterIp = $this->submissionData['submitter_ip'];
            unset($this->submissionData['submitter_ip']);
        }
        if (isset($this->submissionData['submitter_user_agent'])) {
            $this->submitterUserAgent = $this->submissionData['submitter_user_agent'];
            unset($this->submissionData['submitter_user_agent']);
        }
        // Intent-to-sign consent record + signing-journey audit trail captured
        // in the signer's browser. Always extracted from the stored answers so
        // they never leak into the persisted `data`; they are folded into the
        // secure-signature evidence bundle (for signed submissions only) after
        // being validated/sanitised by the SignatureEvidenceBuilder.
        if (isset($this->submissionData['signature_consent'])) {
            if (is_array($this->submissionData['signature_consent'])) {
                $this->signatureConsent = $this->submissionData['signature_consent'];
            }
            unset($this->submissionData['signature_consent']);
        }
        if (isset($this->submissionData['signature_audit_trail'])) {
            if (is_array($this->submissionData['signature_audit_trail'])) {
                $this->signatureAuditTrail = $this->submissionData['signature_audit_trail'];
            }
            unset($this->submissionData['signature_audit_trail']);
        }
        if (isset($this->submissionData['signature_identity'])) {
            if (is_array($this->submissionData['signature_identity'])) {
                $this->signatureIdentity = $this->submissionData['signature_identity'];
            }
            unset($this->submissionData['signature_identity']);
        }
        // A stamp travels only with a finished response. A draft never
        // carries one, so a stamp is never kept for a signature not given.
        if (array_key_exists('signature_stamps', $this->submissionData)) {
            if (is_array($this->submissionData['signature_stamps']) && !$this->isPartial) {
                $this->signatureStamps = $this->submissionData['signature_stamps'];
            }
            unset($this->submissionData['signature_stamps']);
        }
        // Bulk fill invite token. Extracted here rather than stored so it
        // never becomes an answer, and so a leaked export cannot hand anyone a
        // working link to someone else's copy of the form.
        if (isset($this->submissionData['bulk_invite_token'])) {
            if (is_string($this->submissionData['bulk_invite_token'])) {
                $this->bulkInviteToken = $this->submissionData['bulk_invite_token'];
            }
            unset($this->submissionData['bulk_invite_token']);
        }
        // Personal fill link token, for the same reasons as the bulk invite.
        if (isset($this->submissionData[\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY])) {
            if (is_string($this->submissionData[\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY])) {
                $this->fillLinkToken = $this->submissionData[\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY];
            }
            unset($this->submissionData[\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY]);
        }
    }

    /**
     * Get the submission ID
     *
     * @return int|null
     */
    public function getSubmissionId()
    {
        return $this->submissionId;
    }

    /**
     * Close the loop on a bulk fill invite: mark this recipient answered.
     *
     * Inside the caller's transaction on purpose. If the submission commits and
     * this does not, the batch keeps showing the person as outstanding and the
     * next reminder chases someone who already replied — the single most
     * annoying failure this feature can have.
     *
     * Every failure mode here is silent by design. A response that arrives with
     * a stale, forged or already-spent token is still a legitimate response to
     * a public form; the answers are what matter, and refusing them to protect
     * a progress counter would be the wrong trade.
     */
    private function attributeBulkInvite(): void
    {
        if ($this->bulkInviteToken === null || $this->isPartial || !$this->submissionId) {
            return;
        }

        try {
            $payload = BulkInviteTokenSigner::fromConfig()->verify($this->bulkInviteToken);
        } catch (InvalidBulkInviteTokenException) {
            return;
        }

        $recipient = BulkSendRecipient::where('id', $payload['rid'])
            ->where('bulk_send_id', $payload['bid'])
            // The token authorises one response to *this batch's* form, and
            // nothing else. Without this predicate a live invite could be
            // pasted onto a submission to any other public form — including
            // one in another workspace — marking the recipient answered, and
            // pointing `form_submission_id` at a submission the batch's owner
            // cannot even see. That is not a declined attribution, which is
            // deliberately silent; it is attribution to the wrong thing.
            ->whereHas('bulkSend', fn ($query) => $query->where('form_id', $this->form->id))
            ->lockForUpdate()
            ->first();

        if ($recipient === null
            || !is_string($recipient->invite_token_hash)
            || !hash_equals($recipient->invite_token_hash, BulkInviteTokenSigner::hash($this->bulkInviteToken))) {
            return;
        }

        $recipient->forceFill([
            'status' => BulkSendRecipient::STATUS_COMPLETED,
            'completed_at' => now(),
            'form_submission_id' => $this->submissionId,
            // Spend the link. The batch is a record of who was asked, not a
            // reusable public form URL, so one seat yields one response.
            'invite_token_hash' => null,
            'error' => null,
        ])->save();
    }

    /**
     * Whether this write is an owner's edit of a response, which is shown
     * every field and keeps every answer. A batch fill is the owner too, but
     * stands in for a respondent's own answer, so it is not.
     */
    private function ownerEdits(): bool
    {
        return $this->ownerActor !== null && $this->batchFill === null;
    }

    /**
     * Formy batch fill: re-ask, under the form's lock, everything the run was
     * admitted on. The plan, the form's eligibility and its response cap can
     * all change between confirmation and this row, and a cap read outside
     * the lock is a cap a concurrent respondent can overtake.
     *
     * The run is locked first and must still be running, then the item, which
     * must still be pending: the same order stop, retry and resume lock them
     * in, so a stop pressed while a row is being written waits for it instead
     * of deadlocking with it. With the submission insert in the same
     * transaction, the pending item is what makes a retried or doubled runner
     * create the row's response exactly once.
     */
    private function admitBatchFill(Form $form): void
    {
        $ref = $this->batchFill;
        $run = BatchFillRun::query()
            ->select(['id', 'status'])
            ->whereKey($ref->runId)
            ->lockForUpdate()
            ->first();
        if ($run === null || $run->status !== BatchFillRun::STATUS_RUNNING) {
            throw new BatchFillException('run_not_running', 409);
        }
        $item = BatchFillRunItem::query()
            ->whereKey($ref->itemId)
            ->where('run_id', $ref->runId)
            ->lockForUpdate()
            ->first();
        if ($item === null || $item->status !== BatchFillRunItem::STATUS_PENDING) {
            throw new BatchFillException('item_not_pending', 409);
        }

        BatchFillEligibility::assertAvailable($form->workspace);
        $eligibility = app(BatchFillEligibility::class);
        $blockers = $eligibility->blockers($form);
        if ($blockers !== []) {
            throw BatchFillException::ineligible($blockers);
        }
        $capacity = $eligibility->capacity($form);
        if ($capacity['remaining'] !== null && $capacity['remaining'] < 1) {
            throw new BatchFillException('capacity_reached', 422, ['capacity' => $capacity]);
        }

        $this->batchFillItem = $item;
    }

    /**
     * Formy batch fill: mark the row created, inside the transaction that
     * wrote its response, with the number the pipeline gave it. The row's
     * answers leave the run here: the response is now the record of them.
     */
    private function attributeBatchFill(): void
    {
        if ($this->batchFill === null || $this->batchFillItem === null || !$this->submissionId) {
            return;
        }

        $numberField = BatchFillFields::runningNumberField($this->form);
        $number = $numberField !== null ? ($this->formData[$numberField['id']] ?? null) : null;

        $this->batchFillItem->forceFill([
            'status' => BatchFillRunItem::STATUS_CREATED,
            'submission_id' => $this->submissionId,
            'submission_number' => is_scalar($number) && (string) $number !== '' ? mb_substr((string) $number, 0, 64) : null,
            'values' => null,
            'errors' => null,
            'processed_at' => now(),
        ])->save();

        BatchFillRun::query()->whereKey($this->batchFill->runId)->increment('created_count');
    }

    /**
     * Close a personal fill link: answered, by this submission. Inside the
     * caller's transaction, like the bulk invite, and silent on failure.
     */
    private function attributeFillLink(): void
    {
        if ($this->fillLinkToken === null || $this->isPartial || !$this->submissionId) {
            return;
        }

        \App\Service\Forms\FillLinks\FillLinkSubmissions::attribute($this->form, $this->fillLinkToken, (int) $this->submissionId);
    }

    /**
     * Start the multi-signer routing round-trip, if this form runs one.
     *
     * Deliberately inside the caller's transaction: the participant rows carry
     * a snapshot of the document each signer is being asked to approve, so they
     * must be atomic with the submission itself. A crash between the two would
     * otherwise leave either a flow pointing at a row that never existed, or a
     * signed-looking submission nobody was ever asked to sign.
     *
     * Invitation emails are *not* sent here — a queued mail dispatched inside a
     * transaction can reach a worker before the commit lands, handing a signer
     * a link to a row the database does not yet have. They go out after commit.
     */
    private function initiateSigningFlow(): void
    {
        // The stored answers, not the raw request: a start rule has to be
        // judged on the same values the document will carry, including
        // computed fields and hidden prefills.
        if (!$this->signingFlows()->shouldInitiate($this->form, $this->isPartial, $this->formData ?? [])) {
            return;
        }

        $submission = $this->form->submissions()->find($this->submissionId);

        if (!$submission) {
            return;
        }

        $this->dueParticipants = $this->signingFlows()->initiate($submission, $this->form);
    }

    private function signingFlows(): SigningFlowService
    {
        return $this->signingFlowService ??= SigningFlowService::make();
    }

    private function captureProtectedEvidence(): void
    {
        if ($this->evidenceDecision === null || $this->evidenceBindingClaims === null || $this->isPartial || ! $this->submissionId) {
            return;
        }

        $submission = $this->form->submissions()->findOrFail($this->submissionId);
        $submission->refresh();
        $this->evidenceResponse = app(ProtectedCapture::class)->capture(
            $this->form,
            $submission,
            $submission->data ?? [],
            $this->evidenceDecision,
            $this->evidenceBindingClaims,
            $this->signatureConsent ?? [],
        );
    }

    /**
     * A retry that changed nothing reports the evidence it already has. It
     * gets no fresh copy token: that was issued with the first response.
     */
    private function recallProtectedEvidence(): void
    {
        if ($this->evidenceDecision === null || $this->isPartial || ! $this->submissionId) {
            return;
        }

        $request = \App\Models\Evidence\EvidenceRequest::query()
            ->where('form_submission_id', $this->submissionId)
            ->first(['id', 'status']);
        if ($request !== null) {
            $this->evidenceResponse = ['request_id' => $request->id, 'status' => $request->status, 'copy_token' => null];
        }
    }

    /**
     * Resolve the record to update
     *
     * @param array $submissionData
     * @return int|null
     */
    private function resolveRecordToUpdate(array $submissionData, bool $besideSendKeyTarget = false)
    {
        if (empty($this->form->database_fields_update) || ($this->submissionId && ! $besideSendKeyTarget)) {
            return null;
        }
        if (!$this->form->hasFeature('database_fields_update')) {
            abort(403, trans('messages.form_submission.matching_unavailable'));
        }

        $propertyIds = $this->form->database_fields_update;
        $properties = collect($this->form->properties)->filter(function ($property) use ($propertyIds) {
            return in_array($property['id'], $propertyIds, true);
        });
        if ($properties->count() !== count($propertyIds) || count(array_unique($propertyIds)) !== count($propertyIds)) {
            throw ValidationException::withMessages(['data' => trans('messages.form_submission.matching_invalid')]);
        }

        // Build query to find record based on database_fields_update fields
        $query = $this->form->submissions();
        foreach ($properties as $property) {
            $fieldId = $property['id'];

            // Field IDs are interpolated into the JSON column selector below.
            // On PostgreSQL, Laravel's grammar wraps each JSON path segment as
            // `'<segment>'` without escaping quotes, so an unvalidated ID lets
            // a form owner break out of the selector and inject arbitrary SQL
            // into the WHERE clause. (SQLite/MySQL grammars escape quotes, so
            // this is Postgres-specific — and production runs Postgres.)
            if (!self::isSafeFieldId($fieldId)) {
                throw ValidationException::withMessages(['data' => trans('messages.form_submission.matching_invalid')]);
            }

            $newValue = $submissionData[$fieldId] ?? null;
            if (!is_scalar($newValue) || $newValue === ''
                || (is_float($newValue) && !is_finite($newValue))
                || in_array($property['type'], ['signature', 'files', 'repeater', 'matrix', 'multi_select'], true)
                || ($property['type'] === 'url' && ($property['file_upload'] ?? false))) {
                throw ValidationException::withMessages([$fieldId => trans('messages.form_submission.matching_required')]);
            }
            if ($property['type'] === 'phone_number') {
                $newValue = \App\Service\Forms\PhoneInputValue::normalize($property, $newValue);
            }
            $query->where("data->$fieldId", $newValue);
        }
        $records = $query->orderBy('id')->limit(2)->lockForUpdate()->get();
        if ($records->count() > 1) {
            throw ValidationException::withMessages(['data' => trans('messages.form_submission.matching_ambiguous')]);
        }
        $record = $records->first();
        if ($record && $record->hasProtectedEvidence()) {
            abort(403, trans('evidence.errors.response_locked'));
        }
        if ($record && $record->isLockedForExternalWrites()) {
            abort(403, trans('messages.public_form.signing_flow_locked'));
        }
        // Matching on its values is the third public way onto a response, and
        // a signed one is no longer its respondent's to change (Tomer, 27.10).
        if ($record && $record->isSignedForRespondent()) {
            abort(FormSubmission::signedRespondentEditRefusal($this->form));
        }

        if ($record) {
            return $record->id;
        }
        return null;
    }

    /**
     * Store the submission in the database
     *
     * @param array $formData
     * @param string[] $computedKeys Field ids written by the computed resolver.
     */
    private function storeSubmission(array $formData, array $computedKeys = [], ?FormSubmission $submission = null)
    {
        $beforeRevision = $submission?->submission_revision;
        if (!$submission) {
            $submission = new FormSubmission();
            $submission->form_id = $this->form->id;
        }

        // Captured before any mutation below marks the model as existing.
        // Attribution is first-touch: it records the campaign that produced the
        // response, so a later edit must never overwrite it with whatever URL
        // the respondent happened to return on.
        $wasCompletedBeforeThisRequest = $submission->exists
            && $submission->status === FormSubmission::STATUS_COMPLETED;

        $preserveCompletedSignatureEvidence = $wasCompletedBeforeThisRequest
            && ($submission->is_signed
                || is_array(($submission->meta ?? [])['signature_evidence'] ?? null)
                || FormSubmission::dataContainsSignature($this->form, $submission->data));

        $submission->data = $formData;
        if (!$wasCompletedBeforeThisRequest && $this->completionTime !== null) {
            $submission->completion_time = $this->completionTime;
        }

        // Determine submission status
        // Never allow a completed submission to be reverted to partial (prevents race conditions)
        if ($this->isPartial) {
            // Only set partial status if submission is new OR not already completed
            if (!$this->submissionId || $submission->status !== FormSubmission::STATUS_COMPLETED) {
                $submission->status = FormSubmission::STATUS_PARTIAL;
            }
            // If already completed, keep it completed (ignore the partial flag)
        } else {
            $submission->status = FormSubmission::STATUS_COMPLETED;
        }

        // Set under the existing row lock and transaction, only on a real
        // first completion. An edit of a legacy completed row stays undated.
        if (!$this->isPartial && !$wasCompletedBeforeThisRequest && $submission->completed_at === null) {
            $submission->completed_at = now();
        }

        // Once a completed response has signature evidence it remains
        // historically signed. An amendment may make that evidence invalid,
        // but must never erase it or remove the response from signed quotas.
        $submission->is_signed = $preserveCompletedSignatureEvidence
            || FormSubmission::dataContainsSignature($this->form, $formData);

        // Generate a new UUID for new submissions
        if (!$this->submissionId) {
            $submission->public_id = \Illuminate\Support\Str::uuid()->toString();
        }

        // Capture the secure electronic-signature evidence trail for signed
        // submissions. This is what gives the drawn signature legal weight
        // under the Israeli Electronic Signature Law (5761-2001) and satisfies
        // an insurer's outsourcing/cyber-review expectations: an authoritative
        // server timestamp, the signing context (IP + device), and a content
        // hash binding the exact answers that were signed (tamper-evidence).
        // It is intentionally independent of the analytics `ip_tracking`
        // toggle below, which only governs the dashboard IP column.
        $this->applySignatureStamps($submission, $formData);
        $this->applySignatureEvidence($submission, $formData, $preserveCompletedSignatureEvidence);

        // Store IP address in meta if IP tracking is enabled.
        //
        // The decision lives in FormPrivacyPolicy because the audit trail has
        // to make the identical call for the same submission; when the two
        // asked separately, one of them silently stopped asking at all.
        if (FormPrivacyPolicy::storesRespondentIp($this->form) && $this->submitterIp) {
            $existingMeta = $submission->meta ?? [];
            $existingMeta['ip_address'] = $this->submitterIp;
            $submission->meta = $existingMeta;
        }

        // First-touch campaign attribution. Unlike the IP column above this is
        // not gated on `enable_ip_tracking`: it carries no personal data, only
        // the campaign parameters the respondent's own link already exposed.
        //
        // Written when nothing has been recorded yet and the response is not
        // already complete. The "not yet recorded" clause matters for embedded
        // forms: the SDK handshake that carries the host page's campaign can
        // land after the first partial save, and gating purely on "is this row
        // new" would discard that attribution permanently. Once a value exists,
        // or once the response is complete, it is never overwritten.
        $existingMeta = $submission->meta ?? [];
        if (
            !empty($this->attribution)
            && empty($existingMeta['attribution'])
            && !$wasCompletedBeforeThisRequest
        ) {
            $existingMeta['attribution'] = $this->attribution;
            $submission->meta = $existingMeta;
        }

        // Formy batch fill: which run and row made this response, and who ran
        // it. Written once, on creation; an edit later keeps it, like the
        // attribution above, because it records how the response came to be.
        if ($this->batchFill !== null && !$submission->exists) {
            $existingMeta = $submission->meta ?? [];
            $existingMeta['batch_fill'] = [
                'run' => $this->batchFill->runUuid,
                'row' => $this->batchFill->rowKey,
                'by' => $this->ownerActor?->id,
            ];
            $submission->meta = $existingMeta;
        }

        // Pin the computed-fields snapshot only when the rollout flag is on.
        // When off, aggressively clear stale `meta.computed` snapshots so
        // record updates cannot keep serving historical computed metadata.
        $existingMeta = $submission->meta ?? [];
        if ((bool) config('formy.computed_fields', false)) {
            $formulaHash = ComputedFieldResolver::formulaHash($this->form);
            if ($formulaHash !== null) {
                $existingMeta['computed'] = [
                    'formula_hash' => $formulaHash,
                    'values' => collect($computedKeys)
                        ->mapWithKeys(fn ($id) => [(string) $id => $formData[$id] ?? null])
                        ->all(),
                ];
                $submission->meta = $existingMeta;
            } elseif (array_key_exists('computed', $existingMeta)) {
                unset($existingMeta['computed']);
                $submission->meta = $existingMeta;
            }
        } elseif (array_key_exists('computed', $existingMeta)) {
            unset($existingMeta['computed']);
            $submission->meta = $existingMeta;
        }

        // Pin how each repeatable group looked when this response was
        // collected. A group answer is a list of objects keyed by child ids;
        // read back against a definition the owner has since edited, a March
        // response gets relabelled by a July column. Captured from the stored
        // form, never the request, and written only for forms that use a
        // group.
        $existingMeta = $submission->meta ?? [];
        $repeaterSnapshot = RepeaterSnapshot::capture($this->form->properties ?? []);
        if ($repeaterSnapshot !== null) {
            // Never overwrite the definition an already-completed response was
            // collected under. An authorised edit changes answers, not the
            // form the respondent actually saw.
            if (!$wasCompletedBeforeThisRequest || empty($existingMeta[RepeaterSnapshot::META_KEY])) {
                $existingMeta[RepeaterSnapshot::META_KEY] = $repeaterSnapshot;
                $submission->meta = $existingMeta;
            }
        }

        if (!$submission->save()) {
            throw new \RuntimeException('Unable to persist the reviewed form response.');
        }
        $this->materiallyChanged = $beforeRevision === null || $submission->submission_revision !== $beforeRevision;
        $this->submissionId = $submission->id;
        // Snapshot the persisted meta so integrations dispatched after the
        // transaction see the same attribution that was written.
        $this->storedMeta = $submission->meta ?? [];
    }

    /**
     * Write (or clear) the secure electronic-signature evidence bundle on the
     * submission's `meta`, based on whether it currently carries a signature.
     *
     * The bundle records:
     * - `signed_at`       Authoritative server timestamp of the signing. The
     *                     original instant is preserved across re-saves so a
     *                     partial→complete finalize never resets it.
     * - `document_hash`   SHA-256 of the signed answers (tamper-evidence).
     * - `ip_address`      Network origin of the signer (signing context).
     * - `user_agent`      Browser/device of the signer (signing context).
     * - `consent`         Intent-to-sign consent record (ESIGN/UETA + eIDAS
     *                     AdES): which disclosure the signer accepted and when.
     *                     Preserved from the first signing across re-saves.
     * - `audit_trail`     Hash-chained timeline of the signer's journey up to
     *                     signing. Preserved from the first signing across
     *                     re-saves so an owner edit never rewrites the signer's
     *                     recorded ceremony.
     *
    * Evidence is removed only from unsigned rows that never reached a signed,
    * completed state. Completed signed rows preserve their original evidence
    * across amendments so changed content fails integrity verification rather
    * than losing the historical signing record.
     */
    private function applySignatureEvidence(
        FormSubmission $submission,
        array $formData,
        bool $preserveCompletedEvidence = false
    ): void {
        $meta = $submission->meta ?? [];
        $existingEvidence = is_array($meta['signature_evidence'] ?? null)
            ? $meta['signature_evidence']
            : null;

        if ($preserveCompletedEvidence) {
            // Missing legacy evidence is not a new signing ceremony.
            return;
        }

        if ($submission->is_signed) {
            $existing = $existingEvidence ?? [];

            $userAgent = $this->submitterUserAgent !== null
                ? \Illuminate\Support\Str::limit(trim($this->submitterUserAgent), 500, '')
                : null;

            // The consent + audit trail belong to the original signing
            // ceremony: keep whatever was first recorded and only build from
            // the incoming payload when none exists yet, mirroring the
            // `signed_at` preservation rule above.
            $consent = (is_array($existing['consent'] ?? null) ? $existing['consent'] : null)
                ?? \App\Services\Signature\SignatureEvidenceBuilder::buildConsentRecord(
                    $this->signatureConsent,
                    $this->submitterIp,
                    $this->submitterUserAgent
                );
            $auditTrail = (is_array($existing['audit_trail'] ?? null) ? $existing['audit_trail'] : null)
                ?? \App\Services\Signature\SignatureEvidenceBuilder::buildAuditTrail(
                    SignatureStamps::annotateAuditEvents($this->signatureAuditTrail, $this->storedStamps)
                );

            // Verified signer identity (email OTP). Like consent/trail it belongs
            // to the original signing and is preserved across re-saves; the
            // builder trusts the server-issued token, not the client's claim.
            $identity = (is_array($existing['identity'] ?? null) ? $existing['identity'] : null)
                ?? $this->annualReportIdentity
                ?? \App\Services\Signature\SignatureEvidenceBuilder::buildIdentityRecord(
                    $this->signatureIdentity,
                    \App\Services\Signature\SignerIdentityTokenSigner::fromConfig(),
                    (int) $this->form->id,
                    $this->submitterIp,
                    $this->submitterUserAgent
                );
            $annualReport = (is_array($existing['annual_report'] ?? null) ? $existing['annual_report'] : null)
                ?? $this->annualReportEvidence;

            // Each stamp under a signature this response holds, sealed with
            // the rest: the hashes bind the stored stamp, signature and
            // composite to this record.
            $stamps = [];
            foreach ((array) ($meta['signature_stamps'] ?? []) as $fieldId => $record) {
                if (is_array($record) && is_string($fieldId)) {
                    $stamps[] = SignatureStamps::evidence($fieldId, $record);
                }
            }

            $meta['signature_evidence'] = array_filter([
                'version' => 2,
                'signed_at' => $existing['signed_at'] ?? now()->toIso8601String(),
                'hash_algorithm' => 'sha256',
                'document_hash' => FormSubmission::computeDocumentHash($formData),
                'ip_address' => $this->submitterIp ?: ($existing['ip_address'] ?? null),
                'user_agent' => $userAgent ?: ($existing['user_agent'] ?? null),
                'consent' => $consent,
                'audit_trail' => $auditTrail,
                'identity' => $identity,
                'annual_report' => $annualReport,
                'stamps' => $stamps !== [] ? $stamps : null,
                'form_snapshot' => \App\Services\Signature\SignatureEvidenceIntegrity::snapshot($this->form),
            ], fn ($value) => $value !== null);

            $meta['signature_evidence'] = \App\Services\Signature\SignatureEvidenceIntegrity::seal(
                $submission,
                $meta['signature_evidence'],
            );
            $submission->meta = $meta;
        } elseif (array_key_exists('signature_evidence', $meta)) {
            // Signature was removed on a re-save: drop the stale evidence but
            // preserve the "null when empty" invariant so unrelated flows
            // (e.g. the gated analytics IP column) can keep relying on an
            // absent meta object instead of an empty array.
            unset($meta['signature_evidence']);
            $submission->meta = $meta === [] ? null : $meta;
        }
        // Unsigned submissions with no prior evidence leave `meta` untouched —
        // never materialise an empty array where the column was null.
    }

    /**
     * Retrieve data from request object, and pre-format it if needed.
     * - Replace notionforms id with notion field ids
     * - Clean \ in select id values
     * - Stores file and replace value with url
     * - Generate auto increment id & unique id features for rich text field
     */
    private function getFormData(?FormSubmission $submission = null): array
    {
        $data = array_replace(
            $this->submissionData,
            \App\Service\Forms\RepeaterSourceDefaults::forProperties($this->form->properties ?? [], $this->submissionData),
        );
        $properties = collect($this->form->properties);
        // Archived root answers (including fields moved into items) are
        // read-only history. Carry only the locked stored values.
        $finalData = $this->isPartial || ($this->serverMatched && !$this->form->clear_empty_fields_on_update)
            ? ($submission?->data ?? [])
            : array_diff_key($submission?->data ?? [], array_fill_keys($properties->pluck('id')->all(), true));
        // For editable submissions, always include empty values to clear fields
        // For field-matching updates, respect the form's clear_empty_fields_on_update setting
        $shouldSkipEmpty = !$this->isClientProvidedSubmissionId && !($this->form->clear_empty_fields_on_update ?? false);
        $dropped = $this->droppedFieldIds($data, $finalData, $shouldSkipEmpty);

        foreach ($data as $answerKey => $answerValue) {
            $field = $properties->where('id', $answerKey)->first();
            if (!$field) {
                continue;
            }

            // A payment block holds no answer: what a response owes is the
            // server's own record (form_payments), never the browser's.
            if (PaymentBlock::isProviderBlock($field)) {
                continue;
            }

            // Not stored at all, so a hidden upload or signature never
            // leaves temporary storage.
            if (isset($dropped[$answerKey])) {
                continue;
            }

            if ($shouldSkipEmpty && self::isSkippableEmpty($answerValue)) {
                continue;
            }


            // Sanitize only rich text; plain text fields are stored as-is and rendered safely in UI
            if ($field['type'] === 'rich_text') {
                if (is_string($answerValue)) {
                    // Ensure rich text is cleaned with strict allowlist (defense-in-depth)
                    $answerValue = Purify::clean($answerValue);
                }
            }

            if (
                ($field['type'] == 'url' && isset($field['file_upload']) && $field['file_upload'])
                || $field['type'] == 'files'
            ) {
                if (is_array($answerValue)) {
                    $processedFiles = [];
                    foreach ($answerValue as $fileItem) {
                        if (is_string($fileItem) && !empty($fileItem)) {
                            $singleStoredFile = $this->storeFile($fileItem, $field);
                            if ($singleStoredFile) {
                                $processedFiles[] = $singleStoredFile;
                            }
                        }
                    }
                    $finalData[$field['id']] = $processedFiles;
                } else {
                    if (is_string($answerValue) && !empty($answerValue)) {
                        $singleFileResult = $this->storeFile($answerValue, $field);
                        $finalData[$field['id']] = $singleFileResult;
                    } else {
                        $finalData[$field['id']] = $this->storeFile($answerValue, $field); // Handles null/empty $answerValue by returning null
                    }
                }
            } else {
                // Standard field processing (text, ID generation, etc.)
                if (isset($field['generates_uuid']) && $field['generates_uuid'] && $field['type'] == 'text') {
                    if (empty($answerValue) || !Str::isUuid($answerValue)) {
                        $finalData[$field['id']] = $this->form->hasFeature('generated_ids') ? Str::uuid()->toString() : null;
                    } else {
                        $finalData[$field['id']] = $answerValue;
                    }
                } elseif (isset($field['generates_auto_increment_id']) && $field['generates_auto_increment_id'] && $field['type'] == 'text') {
                    $finalData[$field['id']] = $this->autoNumberAnswer($field, $answerValue, $submission);
                } else {
                    $finalData[$field['id']] = $answerValue;
                }
            }
            // Special field types
            if ($field['type'] == 'signature') {
                $finalData[$field['id']] = $this->storeStampedSignature($answerValue, $field)
                    ?? $this->storeSignature($answerValue, $field);
            }
            if ($field['type'] == 'phone_number') {
                $finalData[$field['id']] = \App\Service\Forms\PhoneInputValue::normalize($field, $answerValue);
            }
            if ($field['type'] === \App\Service\Forms\RepeaterSchema::TYPE && is_array($finalData[$field['id']] ?? null)) {
                $originalEntries = $submission?->data[$field['id']] ?? [];
                $finalData[$field['id']] = \App\Service\Forms\RepeaterSchema::restoreArchivedEntries(
                    $field,
                    $finalData[$field['id']],
                    is_array($originalEntries) ? $originalEntries : [],
                );
            }
        }
        // A merge keeps stored answers the payload leaves out; one the
        // respondent's path now hides or skips goes as well.
        return array_diff_key($finalData, $dropped);
    }

    private static function isSkippableEmpty(mixed $value): bool
    {
        return (empty($value) || is_null($value)) && $value !== 0 && $value !== '0' && $value !== false;
    }

    /** The same answers, an unanswered field counting the same whether absent, null or empty. */
    private static function sameAnswers(array $stored, array $incoming): bool
    {
        $answered = fn (array $data): mixed => SubmissionSemanticState::canonical(
            array_filter($data, fn (mixed $value): bool => ! self::isSkippableEmpty($value)),
        );

        return $answered($stored) === $answered($incoming);
    }

    /**
     * The fields whose answers a respondent write drops: those their own
     * rules hid, and those on a page their route skipped
     * (LogicHiddenAnswers). An owner editing a response is shown every
     * field, hidden ones included, so what an owner sends is kept.
     *
     * @return array<string, true>
     */
    private function droppedFieldIds(array $data, array $base, bool $skipEmpty): array
    {
        $this->droppedFieldIds = [];
        if ($this->ownerEdits()) {
            return [];
        }

        // Rules read the response as it will stand: what a merge keeps of
        // the stored answers, overlaid with what was sent.
        $answers = $base;
        foreach ($data as $key => $value) {
            if (!($skipEmpty && self::isSkippableEmpty($value))) {
                $answers[$key] = $value;
            }
        }

        return $this->droppedFieldIds = LogicHiddenAnswers::forForm($this->form, $answers);
    }

    /**
     * Apply server-authoritative computed values to $formData.
     *
     * The totals are those of the answers stored, as the respondent's screen
     * showed them: an answer the respondent's path dropped counts for
     * nothing (LogicHiddenAnswers).
     *
     * @return string[] List of field ids that were written by the resolver.
     */
    private function applyComputedFields(array &$formData): array
    {
        $resolver = app(ComputedFieldResolver::class);
        $resolvedValues = $resolver->resolveForForm($this->form, $formData);
        $computedIds = collect($this->form->properties ?? [])
            ->filter(fn ($field) => ($field['type'] ?? null) === 'computed' && isset($field['id']))
            ->pluck('id')
            ->all();
        $computedValues = [];
        foreach ($computedIds as $id) {
            if ((bool) config('formy.computed_fields', false)) {
                $computedValues[$id] = $resolvedValues[$id] ?? null;
            } else {
                unset($formData[$id]);
            }
        }
        $repeaterValues = $resolver->resolveRepeaterValuesForForm($this->form, $formData, $computedValues);

        foreach (array_replace($computedValues, $repeaterValues) as $fieldId => $value) {
            $formData[$fieldId] = $value;
        }

        $computedGroupIds = [];
        foreach (RepeaterSchema::repeatersIn($this->form->properties ?? []) as $group) {
            $id = $group['id'];
            if (!isset($repeaterValues[$id])) {
                continue;
            }
            $entries = array_map(
                fn ($entry) => is_array($entry) ? array_diff_key($entry, [RepeaterSchema::ENTRY_INDEX_KEY => true]) : $entry,
                $repeaterValues[$id],
            );
            $formData[$id] = array_values(array_filter(
                $entries,
                fn ($entry) => !is_array($entry) || !RepeaterSchema::entryIsEmpty($entry, $group),
            ));
            if (collect(RepeaterSchema::childFields($group))->contains('type', 'computed')) {
                $computedGroupIds[] = $id;
            }
        }

        return array_merge($computedIds, $computedGroupIds);
    }

    /**
     * What an auto-number field holds after this write.
     *
     * The running number is the form's own record of the response, so a value
     * sent in its place is not simply kept: a new response is numbered by the
     * series, and an existing one keeps the number it was issued, also once
     * the plan no longer numbers new ones. The one exception is the owner
     * correcting a response's number to another number in the field's format
     * that no other response holds. Taking any sent value is how two
     * responses could end up with the same number.
     */
    private function autoNumberAnswer(array $field, mixed $sent, ?FormSubmission $submission): mixed
    {
        $issued = ($submission?->data ?? [])[$field['id']] ?? null;
        if ($this->ownerActor !== null && $submission?->exists) {
            $correction = is_string($sent) || is_int($sent) ? trim((string) $sent) : '';
            if ($correction !== '' && $correction !== '0' && $correction !== (string) $issued
                && AutoNumberFormat::parse(
                    AutoNumberFormat::normalizePrefix($field['auto_increment_prefix'] ?? null),
                    AutoNumberFormat::normalizeMinDigits($field['auto_increment_min_digits'] ?? null),
                    $correction,
                ) !== null) {
                $heldElsewhere = $this->form->submissions()
                    ->whereKeyNot($submission->id)
                    ->where('data->' . $field['id'], $correction)
                    ->exists();
                if ($heldElsewhere) {
                    throw ValidationException::withMessages([
                        $field['id'] => trans('messages.auto_number.taken', ['value' => $correction]),
                    ]);
                }
                // The series' guard assumed only it wrote these values.
                $this->autoNumberCorrected = true;

                return $correction;
            }
        }
        if ($issued !== null && $issued !== '') {
            return $issued;
        }

        return $this->form->hasFeature('generated_ids') ? self::AUTO_INCREMENT_ID_PLACEHOLDER : null;
    }

    private function resolveAutoIncrementIds(array &$formData, ?FormSubmission $submission): void
    {
        if ($this->isPartial) {
            foreach ($formData as $fieldId => $value) {
                if ($value === self::AUTO_INCREMENT_ID_PLACEHOLDER) {
                    unset($formData[$fieldId]);
                }
            }

            return;
        }

        if (! in_array(self::AUTO_INCREMENT_ID_PLACEHOLDER, $formData, true)) {
            return;
        }

        $existingData = $submission?->data ?? [];
        $isCompletedEdit = $submission?->exists
            && $submission->status === FormSubmission::STATUS_COMPLETED;
        $number = null;
        $fields = collect($this->form->properties ?? [])->keyBy('id');

        foreach ($formData as $fieldId => $value) {
            if ($value !== self::AUTO_INCREMENT_ID_PLACEHOLDER) {
                continue;
            }

            if (array_key_exists($fieldId, $existingData)) {
                $formData[$fieldId] = $existingData[$fieldId];

                continue;
            }

            if ($isCompletedEdit) {
                unset($formData[$fieldId]);

                continue;
            }

            // One number per response; each field writes it in its own format.
            $number ??= FormAutoIncrementSequence::allocateNext($this->form);
            $formData[$fieldId] = AutoNumberFormat::forField((array) $fields->get($fieldId, []), $number);
        }
    }

    // This is use when updating a record, and file uploads aren't changed.
    private function isSkipForUpload($value)
    {
        $parser = StorageFileNameParser::parse($value);
        $canonicalStoredName = $parser->getMovedFileName();

        if (!$canonicalStoredName) {
            return false; // Input $value couldn't be resolved to a canonical stored name format
        }

        $fullPathToCheck = FileUploadPathService::getFileUploadPath($this->form->id, $canonicalStoredName);
        return Storage::exists($fullPathToCheck);
    }

    /**
     * True when the value is a URL pointing back at this application, which is the
     * shape `FormSubmissionResource` hands to the client for an already-stored file
     * or signature. Shared by `storeFile()` and `storeSignature()` so the two entry
     * points cannot drift apart on what counts as an existing upload.
     */
    private function isLocalAppUrl($value): bool
    {
        if (!is_string($value) || filter_var($value, FILTER_VALIDATE_URL) === false) {
            return false;
        }

        $host = parse_url((string) config('app.url'), PHP_URL_HOST);

        return is_string($host) && $host !== '' && str_contains($value, $host);
    }

    private function validateTemporaryUploads(): void
    {
        $allowsNewUploads = null;
        // A database rollback cannot undo an earlier file move in a rejected batch.
        foreach ($this->form->properties as $field) {
            if (($field['type'] ?? null) !== 'files'
                && !(($field['type'] ?? null) === 'url' && ($field['file_upload'] ?? false))) {
                continue;
            }

            foreach ((array) ($this->submissionData[$field['id']] ?? []) as $value) {
                if (!is_string($value) || $value === '') {
                    continue;
                }
                $allowsNewUploads ??= $this->form->hasFeature('file_upload');
                if (!$allowsNewUploads) {
                    $this->validateUploadReference($value, $field);
                }
                if ($this->isLocalAppUrl($value) || $this->isSkipForUpload($value)) {
                    continue;
                }
                $parser = StorageFileNameParser::parse($value);
                $name = $parser->getMovedFileName();
                if (!$parser->uuid || !$name) {
                    continue;
                }
                $path = FileUploadPathService::resolveTmpFileUploadPath($parser->uuid, $this->form, $field['id']);
                if (Storage::exists($path)) {
                    $this->validateUploadReference($name, $field);
                }
            }
        }
    }

    private function validateUploadReference(string $name, ?array $field): StorageFile
    {
        $rule = $field
            ? StorageFile::forField($this->form, $field)
            : new StorageFile(UploadAssetRequest::FORM_ASSET_MAX_SIZE, [], $this->form);
        if (!$rule->passes($field['id'] ?? 'file', $name)) {
            throw ValidationException::withMessages([$field['id'] ?? 'file' => [$rule->message()]]);
        }

        return $rule;
    }

    /**
     * Custom Back-end Value formatting. Use case:
     * - File uploads (move file from tmp storage to persistent)
     *
     * File can have 2 formats:
     * - file_name-{uuid}.{ext}
     * - {uuid}
     */
    private function storeFile($value, ?array $field = null)
    {
        if (is_null($value) || empty($value)) {
            return null;
        }
        // Handle pre-existing full URLs (e.g., from prefill)
        if ($this->isLocalAppUrl($value)) {
            $fileName = explode('?', basename($value))[0];
            if (FilenameUrlEncoder::isEncoded($fileName)) {
                $fileName = FilenameUrlEncoder::decode($fileName);
            }

            // Existing submission uploads come back to the client as signed URLs, and
            // FileInput writes that URL straight back into the submitted value. Editing
            // a submission without touching the file must keep the stored file, not look
            // for it under the temporary assets path and drop it.
            if ($this->isSkipForUpload($fileName)) {
                $parser = StorageFileNameParser::parse($fileName);

                return $parser->getMovedFileName() ?? $fileName;
            }

            $path = FormController::ASSETS_UPLOAD_PATH . '/' . $fileName; // Assuming assets are in a defined path

            // `assets/forms` is a single directory shared by every workspace, and
            // $fileName is derived from a client-supplied URL. Without an ownership
            // check any anonymous submitter could name another workspace's logo or
            // cover image here — asset URLs are handed out publicly by
            // `GET /api/forms/{slug}` — and have it taken out of that workspace.
            if (!$this->referencesOwnAsset($fileName)) {
                return null;
            }
            if ($field) {
                $this->validateUploadReference($value, $field);
            }

            $newPath = FileUploadPathService::getFileUploadPath($this->form->id, $fileName);
            $fileSize = Storage::exists($path) ? (int) Storage::size($path) : 0;
            // Copy rather than move: the asset stays owned by the form that uploaded
            // it, and a submission must never remove it from the shared directory.
            if (!$this->copyStoredFile($path, $newPath)) {
                return null;
            }
            \App\Service\Storage\WorkspaceStorageService::add($this->form->workspace_id, $fileSize);
            return $fileName;
        }

        $shouldSkip = $this->isSkipForUpload($value);

        if ($shouldSkip) {
            // File (based on canonical name derived from $value) already exists in permanent storage.
            // Return its canonical name.
            $parser = StorageFileNameParser::parse($value);
            return $parser->getMovedFileName() ?? $value; // Fallback to $value if canonical somehow fails (defensive)
        }

        // Process as a new file upload (or one whose temp version needs to be moved)
        $fileNameParser = StorageFileNameParser::parse($value); // $value is the temp file reference (e.g., originalname_uuid.ext or uuid)

        if (!$fileNameParser || !$fileNameParser->uuid) {
            return null; // Cannot derive UUID from the reference
        }
        $fileNameInTmp = FileUploadPathService::resolveTmpFileUploadPath($fileNameParser->uuid, $this->form, $field['id'] ?? null);
        if (!Storage::exists($fileNameInTmp)) {
            return null; // Temporary file not found
        }
        $movedFileName = $fileNameParser->getMovedFileName(); // This is the canonical name for storage
        if (empty($movedFileName)) {
            return null; // Canonical name generation failed
        }
        $rule = $this->validateUploadReference($movedFileName, $field);
        if ($rule->inspection?->isSvg && !Storage::put($fileNameInTmp, $rule->inspection->sanitizedContents)) {
            throw new \RuntimeException('Unable to sanitize the submission upload.');
        }
        $completeNewFilename = FileUploadPathService::getFileUploadPath($this->form->id, $movedFileName);
        $fileSize = (int) Storage::size($fileNameInTmp);
        PlanPolicy::assertCanStoreFile($this->form->workspace->fresh(), $fileSize);
        if (!$this->moveStoredFile($fileNameInTmp, $completeNewFilename)) {
            return null; // Never record a filename for a file that is not in permanent storage
        }
        \App\Service\Storage\WorkspaceStorageService::add($this->form->workspace_id, $fileSize);
        return $movedFileName;
    }

    /**
     * Moves a file into permanent storage.
     *
     * Storage::move() swallows the underlying UnableToMoveFile and returns false, so the
     * return value has to be checked: recording a filename for a file that never landed
     * leaves the submission pointing at storage that does not exist.
     */
    private function moveStoredFile(string $from, string $to): bool
    {
        if (Storage::move($from, $to)) {
            return true;
        }

        Log::error('Failed to move submission file to permanent storage', [
            'form_id' => $this->form->id,
            'disk' => config('filesystems.default'),
            'from' => $from,
            'to' => $to,
        ]);

        return false;
    }

    /**
     * Whether a form property ID is safe to interpolate into a JSON column
     * selector. Property IDs are UUIDs, so anything outside the alphabet used
     * by `FormLogicConditionChecker` is rejected outright.
     */
    public static function isSafeFieldId($fieldId): bool
    {
        return is_string($fieldId) && preg_match('/^[a-zA-Z0-9_-]+$/', $fieldId) === 1;
    }

    /**
     * Whether a shared-asset filename is actually referenced by this form.
     *
     * Form assets (cover, logo, select-option images, nf-audio blocks) all live
     * in one global `assets/forms` directory, so possession of a filename says
     * nothing about ownership. Only a file this form already points at may be
     * pulled into its submission storage.
     */
    private function referencesOwnAsset(string $fileName): bool
    {
        if ($fileName === '' || str_contains($fileName, '/')) {
            return false;
        }

        $haystack = json_encode([
            $this->form->cover_picture,
            $this->form->logo_picture,
            $this->form->properties,
        ]);

        if (!is_string($haystack)) {
            return false;
        }

        foreach (array_unique([$fileName, FilenameUrlEncoder::encode($fileName)]) as $candidate) {
            if ($candidate !== '' && str_contains($haystack, $candidate)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Copies a file into this form's permanent storage, leaving the source in place.
     */
    private function copyStoredFile(string $from, string $to): bool
    {
        if (Storage::exists($to)) {
            return true;
        }

        if (Storage::copy($from, $to)) {
            return true;
        }

        Log::error('Failed to copy form asset to submission storage', [
            'form_id' => $this->form->id,
            'disk' => config('filesystems.default'),
            'from' => $from,
            'to' => $to,
        ]);

        return false;
    }

    /**
     * Whether stamps sent with this request may be stored at all.
     *
     * Only the signer applies a stamp: never an owner editing a response, a
     * batch the owner fills, or a draft. And only while the form's plan
     * includes it; past that the field is an ordinary signature.
     */
    private function appliesSignatureStamps(): bool
    {
        return $this->signatureStamps !== null && $this->signatureStamps !== []
            && $this->ownerActor === null
            && $this->batchFill === null
            && !$this->isPartial
            && SignatureStamps::entitled($this->form);
    }

    /**
     * Store a signature drawn over a stamp: both layers re-encoded, and the
     * composite the field keeps drawn here from them.
     *
     * Returns the composite's stored name, or null to store the answer as an
     * ordinary signature (no stamp, or the field does not take one).
     */
    private function storeStampedSignature(mixed $value, array $field): ?string
    {
        $fieldId = (string) ($field['id'] ?? '');
        if (!is_string($value) || !str_starts_with($value, 'data:')
            || !$this->appliesSignatureStamps()
            || SignatureStamps::modeFor($this->form, $field) === SignatureStamps::MODE_OFF
            || !is_array($this->signatureStamps[$fieldId] ?? null)) {
            return null;
        }

        try {
            $entry = SignatureStamps::parse($this->signatureStamps[$fieldId]);
            $rendered = SignatureStamps::render($entry);
        } catch (\Throwable $exception) {
            // Validated already, so this is the image library failing, not
            // the signer. Their signature is kept as they saw it.
            Log::warning('Signature stamp could not be composed; storing the signature as sent', [
                'form_id' => $this->form->id,
                'field_id' => $fieldId,
                'reason' => $exception->getMessage(),
            ]);

            return null;
        }

        $files = SignatureStamps::store($this->form, $rendered, true);
        if ($files === null || $files['composite'] === null) {
            return null;
        }
        $this->storedStamps[$fieldId] = SignatureStamps::record($entry, $rendered, $files);

        return $files['composite'];
    }

    /**
     * Keep `meta.signature_stamps` in step with the signatures stored.
     *
     * A stamp stays recorded only while its field still holds the composite
     * it was stored with: a signature given again without a stamp, or
     * removed, takes its stamp record with it.
     */
    private function applySignatureStamps(FormSubmission $submission, array $formData): void
    {
        $meta = $submission->meta ?? [];
        $records = is_array($meta['signature_stamps'] ?? null) ? $meta['signature_stamps'] : [];
        foreach ($this->storedStamps as $fieldId => $record) {
            $records[$fieldId] = $record;
        }
        $records = array_filter($records, function ($record, $fieldId) use ($formData) {
            return is_array($record)
                && is_string($record['files']['composite'] ?? null)
                && ($formData[$fieldId] ?? null) === $record['files']['composite'];
        }, ARRAY_FILTER_USE_BOTH);

        if ($records !== []) {
            $meta['signature_stamps'] = $records;
            $submission->meta = $meta;
        } elseif (array_key_exists('signature_stamps', $meta)) {
            unset($meta['signature_stamps']);
            $submission->meta = $meta === [] ? null : $meta;
        }
    }

    private function storeSignature(?string $value, ?array $field = null)
    {
        // Edit URLs and field-scoped uploads use the same ownership checks as other files.
        if ($value && ! str_starts_with($value, 'data:')) {
            return $this->storeFile($value, $field);
        }
        if ($value == null) {
            return null;
        }
        // Validation refuses anything but a PNG or JPEG of a sane size; this
        // is the same check again for a job queued before it did.
        $signature = \App\Service\Forms\SignatureDataUrl::decode($value);
        if ($signature === null) {
            Log::warning('Refused to store a signature that is not a PNG or JPEG image', [
                'form_id' => $this->form->id,
            ]);

            return null;
        }
        $fileName = 'sign_' . (string) Str::uuid() . $signature['extension'];
        $completeNewFilename = FileUploadPathService::getFileUploadPath($this->form->id, $fileName);
        $decoded = $signature['bytes'];
        if (!Storage::put($completeNewFilename, $decoded, ['mimetype' => $signature['mime']])) {
            Log::error('Failed to store submission signature', [
                'form_id' => $this->form->id,
                'disk' => config('filesystems.default'),
                'to' => $completeNewFilename,
            ]);
            return null;
        }
        \App\Service\Storage\WorkspaceStorageService::add($this->form->workspace_id, strlen($decoded));
        return $fileName;
    }

    /**
     * Adds prefill from hidden fields
     *
     * @param  AnswerFormRequest  $request
     */
    private function addHiddenPrefills(array &$formData, array $computedKeys = []): void
    {
        // Hidden-logic evaluation must see authoritative computed values, but
        // must NOT see other in-flight transformations from $formData (file
        // upload tokens, normalized phone strings, etc.) that could change
        // pre-existing logic outcomes for non-computed forms.
        $logicInput = $this->submissionData;
        foreach ($computedKeys as $computedKey) {
            $logicInput[$computedKey] = $formData[$computedKey] ?? null;
        }

        collect($this->form->properties)->filter(function ($property) use ($logicInput) {
            // A dropped answer is not replaced by the field's prefill either.
            // The respondent's screen worked the totals out with the field
            // unanswered, and the stored totals, worked out from what is
            // stored, have to match it.
            return !isset($this->droppedFieldIds[$property['id'] ?? ''])
                && FormLogicPropertyResolver::isHidden($property, $logicInput);
        })->each(function (array $property) use (&$formData) {
            // If a value is already set, we don't do anything for this property
            if (array_key_exists($property['id'], $formData) && $formData[$property['id']] !== '' && $formData[$property['id']] !== [] && !is_null($formData[$property['id']])) {
                return;
            }

            // Handle ID Generation for text fields
            if ($property['type'] == 'text') {
                if (isset($property['generates_uuid']) && $property['generates_uuid']) {
                    $formData[$property['id']] = $this->form->hasFeature('generated_ids') ? Str::uuid()->toString() : null;
                    return; // ID generated, so we skip prefill logic for this field.
                }

                if (isset($property['generates_auto_increment_id']) && $property['generates_auto_increment_id']) {
                    $formData[$property['id']] = $this->form->hasFeature('generated_ids')
                        ? self::AUTO_INCREMENT_ID_PLACEHOLDER
                        : null;
                    return; // ID generated, so we skip prefill logic for this field.
                }
            }

            // From here, it's prefill logic.
            //
            // Formy: `prefill_today` is checked before the null-prefill guard.
            // The editor clears `prefill` whenever the toggle is on (there is
            // no literal value to store), so upstream's ordering made the
            // date branch below unreachable and hidden "today" fields arrived
            // empty for submissions that don't come from the browser (API,
            // no-JS).
            if ($property['type'] === 'date' && ($property['prefill_today'] ?? false)) {
                $formData[$property['id']] = ($property['time_only'] ?? false)
                    // Hours-only fields store a bare `H:i`, with no date attached.
                    ? now()->format('H:i')
                    : now()->format(($property['with_time'] ?? false) ? 'Y-m-d H:i' : 'Y-m-d');

                return;
            }

            if (!isset($property['prefill']) || is_null($property['prefill'])) {
                return;
            }
            if (in_array($property['type'], ['files']) || ($property['type'] == 'url' && isset($property['file_upload']) && $property['file_upload'])) {
                return;
            }

            $formData[$property['id']] = $property['prefill'];
        });
    }

    /**
     * Get the processed form data including the submission ID
     *
     * @return array
     */
    public function getProcessedData(): array
    {
        if ($this->formData === null) {
            $this->formData = $this->getFormData();
        }
        $data = $this->formData;
        $data['submission_id'] = $this->submissionId;
        return $data;
    }
}
