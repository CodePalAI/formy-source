<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Requests\AnswerFormRequest;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionSendKey;
use App\Http\Resources\FormResource;
use App\Http\Resources\FormSubmissionResource;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Service\Forms\Analytics\UserAgentHelper;
use App\Service\Forms\FormSubmissionProcessor;
use App\Service\Forms\FormBrand;
use App\Service\Forms\FormCleaner;
use App\Service\Forms\PastAnswerSuggestions;
use App\Service\Forms\SaveForLater\ResumeLinks;
use App\Service\Forms\SubmissionUrlService;
use App\Service\Storage\SafeFileResponseService;
use App\Service\WorkspaceHelper;
use App\Services\Evidence\Binding\ChangedDefinitionBinding;
use App\Services\Evidence\Binding\DisplayBinding;
use App\Services\Evidence\Binding\MalformedBinding;
use App\Services\Evidence\Binding\InvalidBinding;
use App\Services\Evidence\Binding\WrongFormBinding;
use App\Services\Evidence\Binding\ExpiredBinding;
use App\Services\Evidence\Capture\DisclosureRegistry;
use App\Services\Evidence\Capture\EvidenceUnavailable;
use App\Services\Evidence\Capture\FormDefinitionObject;
use App\Services\Evidence\Admission\ProfileAdmission;
use App\Service\Forms\FormRevision;
use App\Service\Forms\Submissions\PublicSendKey;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Exceptions\PlanLimitException;
use App\Exceptions\SubmissionRevisionException;
use App\Service\Payments\FormPaymentState;
use App\Service\Payments\RespondentPaymentRefusal;
use App\Service\Plans\RespondentPlanRefusal;
use App\Service\Privacy\FormPrivacyPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class PublicFormController extends Controller
{
    public function show(Request $request, Form $form)
    {
        if ($form->visibility === 'draft' && $form->workspace !== null) {
            return $this->notPublishedResponse($form);
        }

        // Ensure form is public or closed
        if (!in_array($form->visibility, ['public', 'closed'])) {
            abort(404, trans('messages.public_form.not_found'));
        }
        if ($form->workspace == null) {
            // Workspace deleted
            return $this->error([
                'message' => trans('messages.public_form.not_found'),
            ], 404);
        }

        $documentRevision = $form->document_template === null
            ? null
            : \App\Services\Pdf\FormDocumentTemplate::definitionHash($form);
        $formCleaner = new FormCleaner();

        // Disable pro features if needed
        $cleaned = $formCleaner
            ->processForm($request, $form)
            ->logPublicDrops($form)
            ->performCleaning($form->workspace)
            ->getData();
        $form->fill($cleaned);
        // Not fillable, so set directly: the purified description.
        if (array_key_exists('description', $cleaned)) {
            $form->description = $cleaned['description'];
        }

        // The workspace brand, for every design setting the form left on
        // Formy's default. Response only, never persisted: changing the brand
        // restyles such forms at once. See FormBrand.
        FormBrand::applyToForm($form);

        // Merged into the response only, never persisted: the form on disk stays
        // exactly what its author built, so switching this on is reversible by
        // switching it off. See PastAnswerSuggestions.
        $form->properties = PastAnswerSuggestions::mergeInto($form);

        return (new FormResource($form))
            ->withDocumentTemplateRevision($documentRevision)
            ->withJourneyContext('public')
            ->setCleanings($formCleaner->getPerformedCleanings());
    }

    /**
     * A draft's public link is still a 404 (nothing to index, nothing to fill),
     * but it says why, so the page can tell a respondent "not open yet" rather
     * than "deleted", and hand its editor the way to publish it. Anyone who
     * cannot edit the form learns only that code: not its title, not its slug.
     */
    private function notPublishedResponse(Form $form)
    {
        $canEdit = $this->requesterCanEdit($form);

        $body = [
            'message' => trans('messages.public_form.not_published'),
            'code' => 'form_not_published',
            'can_edit' => $canEdit,
        ];
        if ($canEdit) {
            $body['slug'] = $form->slug;
        }

        return $this->error($body, 404);
    }

    private function requesterCanEdit(Form $form): bool
    {
        $user = Auth::user();
        if (!$user) {
            return false;
        }

        try {
            return $user->can('update', $form);
        } catch (\Symfony\Component\HttpKernel\Exception\HttpException) {
            // The token-scoped policy branch conceals other tenants' forms with
            // abort(404); here that just means "not yours".
            return false;
        }
    }

    public function view(Request $request, Form $form)
    {
        // Ensure form is public
        if ($form->visibility !== 'public') {
            abort(404, trans('messages.public_form.not_found'));
        }

        if ($form->workspace == null) {
            return $this->error([
                'message' => trans('messages.public_form.not_found'),
            ], 404);
        }

        if (Auth::check()) {
            return $this->success([
                'message' => trans('messages.public_form.viewed_by_user'),
            ]);
        }

        // Count the view. What it records about the visitor follows the same
        // settings as the response: a protected questionnaire collects nothing
        // beyond the answers, so its view is a bare count, and the country
        // (the one value that needs the visitor's IP) is looked up only where
        // the owner enabled IP collection.
        $meta = FormPrivacyPolicy::isProtected($form)
            ? null
            : (new UserAgentHelper($request))->getMetadata(FormPrivacyPolicy::storesRespondentIp($form));
        $form->views()->create(['meta' => $meta]);

        // Keep the summary/header and traffic breakdown in sync with the chart.
        $form->forget('views_count');
        Cache::forget('form_stats_metadata_' . $form->id);

        return $this->success([
            'message' => trans('messages.public_form.viewed'),
        ]);
    }

    public function listUsers(Request $request, Form $form)
    {
        // Check that form has user field
        if (!$form->has_user_field) {
            return [];
        }

        // Use serializer
        $workspace = $form->workspace;

        return (new WorkspaceHelper($workspace))->getAllUsers();
    }

    public function showAsset(string $assetFileName, SafeFileResponseService $safeFileResponseService)
    {
        $path = FormController::ASSETS_UPLOAD_PATH . '/' . $assetFileName;
        if (!Storage::exists($path)) {
            return $this->error([
                'message' => trans('messages.public_form.file_not_found'),
                'file_name' => $assetFileName,
            ]);
        }

        return $safeFileResponseService->serve($path, $assetFileName);
    }

    /**
     * Handle partial form submissions
     *
     * @param array $submissionData
     * @return \Illuminate\Http\JsonResponse
     */
    private function handlePartialSubmissions(array $submissionData, Form $form)
    {
        // A draft the respondent saved to continue later never keeps a
        // signature, whichever path writes it.
        if (is_string($submissionData['submission_id'] ?? null)
            && ResumeLinks::draftIsLinked($form, $submissionData['submission_id'])) {
            unset($submissionData['signature_stamps']);
            $submissionData = ResumeLinks::withoutSignatures($form, $submissionData);
        }
        if (!self::hasAnyAnswer($submissionData, $form)) {
            return $this->error([
                'message' => trans('messages.public_form.partial_requires_field')
            ], 422);
        }

        $submissionData['is_partial'] = true;
        $job = new StoreFormSubmissionJob($form, $submissionData);
        $job->handle();

        return $this->success(array_merge([
            'message' => trans('messages.public_form.partial_saved'),
        ], $job->publicAcknowledgement()))->header('Cache-Control', 'no-store');
    }

    private static function hasAnyAnswer(array $submissionData, Form $form): bool
    {
        $fieldIds = array_flip(array_filter(array_column($form->properties ?? [], 'id'), 'is_string'));
        foreach ($submissionData as $key => $value) {
            if ((Str::isUuid($key) || isset($fieldIds[$key])) && !empty($value)) {
                return true;
            }
        }

        return false;
    }

    /**
     * "שמירה והמשך אחר כך": keep the draft on the server, without its
     * signatures, and email the respondent a link that reopens it on any
     * device. Saving again to the address the live link went to sends
     * nothing new; it moves that link to where the respondent is now.
     *
     * A quiet save is the page keeping that link current as the respondent
     * goes on. It never sends mail: when the link it would move is no longer
     * the live one, it stores nothing and says so.
     */
    private function saveForLater(AnswerFormRequest $request, array $submissionData, Form $form)
    {
        if (!$form->offersSaveForLater()) {
            return $this->error([
                'code' => 'save_for_later_unavailable',
                'message' => trans('messages.save_for_later.unavailable'),
            ], 403)->header('Cache-Control', 'no-store');
        }

        $intent = $request->saveForLaterIntent();
        $links = app(ResumeLinks::class);
        $draft = is_string($submissionData['submission_id'] ?? null)
            ? SubmissionUrlService::resolveSubmission($form, $submissionData['submission_id'])
            : null;
        if ($intent['quiet'] && $links->wouldMail($draft, $intent['email'], false)) {
            return $this->error([
                'code' => 'save_for_later_link_gone',
                'message' => trans('messages.save_for_later.link_gone'),
            ], 422)->header('Cache-Control', 'no-store');
        }
        if ($links->wouldMail($draft, $intent['email'], $intent['resend'])
            && ($retryAfter = $links->mailRetryAfter($form, $intent['email'], $request->ip())) !== null) {
            return $this->error([
                'code' => 'save_for_later_rate_limited',
                'retry_after' => $retryAfter,
                'message' => trans('messages.save_for_later.rate_limited'),
            ], 429)->header('Retry-After', (string) $retryAfter)->header('Cache-Control', 'no-store');
        }

        // A signature, and a company stamp laid under it, are captured again
        // when the form is sent; a draft never keeps either.
        unset($submissionData['save_for_later'], $submissionData['signature_stamps']);
        $submissionData = ResumeLinks::withoutSignatures($form, $submissionData);
        if (!self::hasAnyAnswer($submissionData, $form)) {
            return $this->error([
                'code' => 'save_for_later_empty',
                'message' => trans('messages.save_for_later.empty'),
            ], 422);
        }

        $submissionData['is_partial'] = true;
        $job = new StoreFormSubmissionJob($form, $submissionData);
        $job->handle();
        $acknowledgement = $job->publicAcknowledgement();
        if (($acknowledgement['processing_status'] ?? null) !== 'saved' || $job->matchedExistingSubmission()) {
            return $this->error([
                'code' => 'save_for_later_unavailable',
                'message' => trans('messages.save_for_later.unavailable'),
            ], 403)->header('Cache-Control', 'no-store');
        }

        ['link' => $link, 'mailed' => $mailed] = $links->issue(
            $form,
            $job->committedSubmission(),
            $intent['email'],
            ['page' => $intent['page'], 'history' => $intent['history']],
            $intent['resend'],
            $intent['locale'],
            $request->ip(),
        );

        return $this->success(array_merge([
            'message' => trans($mailed ? 'messages.save_for_later.saved' : 'messages.save_for_later.saved_again'),
        ], $acknowledgement, [
            'save_for_later' => [
                'email' => $intent['email'],
                'mailed' => $mailed,
                'sent_at' => $link->created_at->toIso8601String(),
                'expires_at' => $link->expires_at->toIso8601String(),
            ],
        ]))->header('Cache-Control', 'no-store');
    }

    public function answer(AnswerFormRequest $request, Form $form, FormSubmissionProcessor $formSubmissionProcessor)
    {
        // A send the browser repeats because it never heard back. When an
        // earlier try stored it, that try already passed the door checks
        // below (the form open and not full, the storage quota, the
        // response's own locks): the job answers with that response, or lets
        // this try replace its answers where its respondent could still have
        // changed them, rechecking under its locks what such a rewrite needs
        // ("Repeated sends" in docs/development/submission-revisions.mdx).
        // The signed-document check still runs unless that response is
        // already on the meter.
        $sendKey = PublicSendKey::fromInput($request->input('send_key'), $request->input('send_attempt'));
        $landedSubmissionId = $sendKey === null ? null : FormSubmissionSendKey::query()
            ->where('form_id', $form->id)
            ->where('send_key', $sendKey->key)
            ->value('form_submission_id');
        $landedSubmissionId = $landedSubmissionId === null ? null : (int) $landedSubmissionId;

        // Check if user can answer this form
        if ($landedSubmissionId === null) {
            $this->authorize('answer', $form);
        }
        $expectedFormRevision = SubmissionRevision::formFromRequest($request);
        FormRevision::check($form, $expectedFormRevision);
        $isPartial = $request->isLegitimatePartialSubmission();
        // Formy payments: a response the form could not take the payment for
        // is refused before anything is checked or kept. The job checks again
        // under its lock, where the amount is also worked out.
        if (!$isPartial && ($paymentState = FormPaymentState::for($form)) !== null && !$paymentState->isReady()) {
            throw RespondentPaymentRefusal::unavailable($form, $paymentState->reason);
        }
        $evidenceDecision = app(ProfileAdmission::class)->evaluate($form);
        $evidenceBindingClaims = null;
        if ($evidenceDecision?->profile === 'protected') {
            // `filled`, not `has`: the public client always sends both
            // identifier keys, null for a new response.
            $inactiveField = match (true) {
                $request->boolean('evidence.framed') => 'evidence.framed',
                $isPartial || $request->boolean('is_partial') => 'is_partial',
                $request->filled('submission_id') => 'submission_id',
                $request->filled('submission_hash') => 'submission_hash',
                $request->filled('bulk_invite_token') => 'bulk_invite_token',
                default => null,
            };
            if ($inactiveField !== null) {
                return $this->error([
                    'code' => 'protected_entry_point_inactive',
                    'message' => trans('evidence.errors.protected_entry_point_inactive'),
                    'errors' => [$inactiveField => [trans('evidence.errors.protected_entry_point_inactive')]],
                ], 422);
            }
            if ($evidenceDecision->availability !== 'available') {
                return $this->error([
                    'code' => 'evidence_unavailable',
                    'retry_after' => 30,
                    'message' => trans('evidence.errors.evidence_unavailable'),
                ], 503)->header('Retry-After', '30');
            }
            if ($evidenceDecision->capacity !== 'self' && ! $request->boolean('evidence.capacity_acknowledged')) {
                return response()->json([
                    'code' => 'evidence_capacity_required',
                    'message' => trans('validation.accepted', ['attribute' => 'evidence.capacity_acknowledged']),
                    'errors' => ['evidence.capacity_acknowledged' => [trans('validation.accepted', ['attribute' => 'evidence.capacity_acknowledged'])]],
                ], 422);
            }
            if ($consentErrors = $this->protectedConsentErrors($request)) {
                return response()->json([
                    'message' => trans('validation.invalid'),
                    'errors' => $consentErrors,
                ], 422);
            }
            try {
                $evidenceBindingClaims = app(DisplayBinding::class)->verify(
                    (string) $request->input('evidence.binding', ''),
                    $form,
                    app(FormDefinitionObject::class)->definitionDigest($form),
                );
            } catch (ChangedDefinitionBinding|ExpiredBinding) {
                return $this->error([
                    'code' => 'evidence_form_changed',
                    'message' => trans('evidence.errors.evidence_form_changed'),
                ], 409);
            } catch (MalformedBinding|InvalidBinding|WrongFormBinding) {
                return response()->json([
                    'code' => 'evidence_binding_invalid',
                    'message' => trans('validation.required', ['attribute' => 'evidence.binding']),
                    'errors' => ['evidence.binding' => [trans('validation.required', ['attribute' => 'evidence.binding'])]],
                ], 422);
            }
        }
        \App\Services\Signing\SigningDocumentPolicy::assertSubmissionAllowed($form, $request->all(), $isPartial);
        \App\Services\Pdf\FormDocumentTemplate::assertSubmission($form, $request->all(), $isPartial);

        // Plan-tier signed-submission quota. Only signatures consume quota;
        // unsigned submissions are unlimited on every tier. Free counts a
        // calendar month; paid tiers count the billing period. Partial
        // submissions never count — only a user-finished response. The unit is
        // the document: a multi-signer round-trip reserves one unit at the
        // door, so a chain the door admitted can always finish.
        // The structured `plan_limit` payload lets the public form page render
        // a polished neutral unavailable state via `formatPublicLimitMessage`
        // instead of leaking owner-plan copy to respondents.
        //
        // A repeat whose earlier try stored a response already on the meter
        // (completed and signed, or out for signature) is answered with that
        // response as it is, so checking it again would count its document
        // twice. One not on the meter yet may be signed by this try, and is
        // checked like any send: for an ordinary send this is the only check.
        if (!$isPartial && $form->workspace && ! $this->landedOnSignedMeter($landedSubmissionId)) {
            $documents = \App\Services\Signing\SigningFlowService::meteredDocumentCount(
                $form,
                \App\Models\Forms\FormSubmission::dataContainsSignature($form, $request->all()),
                // The owner's start rule decides whether this response routes
                // at all. Reserving a chain it excludes would refuse exactly
                // the responses the rule exists to let through cheaply.
                $request->all(),
            );

            // A personal fill link reserved its document when it was sent (or
            // is a free test before the Fireberry trial), so it always completes.
            if ($documents > 0 && ! \App\Service\Forms\FillLinks\FillLinkSubmissions::quotaExempt(
                $form,
                $request->input(\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY),
            )) {
                try {
                    \App\Service\Plans\PlanPolicy::assertCanSubmitSigned($form->workspace, $documents);
                } catch (\App\Exceptions\PlanLimitException $refusal) {
                    app(\App\Service\Plans\SignerBlockedNotifier::class)->notify($form, $refusal);

                    // The respondent learns that the form cannot be signed
                    // now, and nothing about why: the owner's allowance, usage
                    // and the plan that would lift it are not theirs to see.
                    return RespondentPlanRefusal::response($refusal);
                }
            }
        }

        // Signer identity gate. When the form requires it, a signed (non-partial)
        // submission must carry a valid server-issued identity token matching the
        // verified email — we trust the token, never the client's claim. Forms
        // that don't opt in are unaffected.
        if (!$isPartial && $form->require_signer_identity_verification
            && \App\Models\Forms\FormSubmission::dataContainsSignature($form, $request->all())) {
            $identity = $request->input('signature_identity');
            $verified = false;
            if (is_array($identity) && is_string($identity['email'] ?? null) && is_string($identity['token'] ?? null)) {
                try {
                    app(\App\Services\Signature\SignerIdentityTokenSigner::class)
                        ->verifyFor($identity['token'], (int) $form->id, $identity['email']);
                    $verified = true;
                } catch (\App\Services\Signature\InvalidSignerIdentityTokenException) {
                    $verified = false;
                }
            }
            if (!$verified) {
                return $this->error([
                    'message' => trans('messages.signer_verification.required'),
                    'reason' => 'signer_identity_required',
                ], 422);
            }
        }

        // Total-storage quota. Sum the bytes this submission would persist
        // (file uploads + signatures, still in tmp) and block when the
        // workspace would exceed its plan's storage allotment. Partial
        // submissions also move their files into permanent storage. Refused
        // in the same neutral words as a refused signature: the owner's
        // storage figures and the plan that would lift them are not the
        // respondent's to see.
        if ($form->workspace && $landedSubmissionId === null) {
            $incomingBytes = \App\Service\Storage\WorkspaceStorageService::incomingSubmissionBytes($form, $request->all());
            if ($incomingBytes > 0) {
                try {
                    \App\Service\Plans\PlanPolicy::assertCanStoreFile($form->workspace, $incomingBytes);
                } catch (PlanLimitException $refusal) {
                    return $this->refuseRespondent($form, $refusal);
                }
            }
        }

        $isFirstSubmission = ($form->submissions_count === 0);

        // Use raw data for partial submissions (don't validate all required fields)
        // Use validated data for complete submissions
        $submissionData = $isPartial
            ? $request->all()
            : $request->validated();

        // Process submission hash and ID
        $submissionData = $this->processSubmissionIdentifiers($request, $submissionData, $form, $landedSubmissionId);
        $submissionData['expected_form_revision'] = $expectedFormRevision;
        unset($submissionData['send_key'], $submissionData['send_attempt']);
        if ($sendKey !== null) {
            $submissionData['send_key'] = $sendKey->key;
            $submissionData['send_attempt'] = $sendKey->attempt;
        }

        // Submission context for the signature-evidence trail and the optional
        // analytics IP column. IP + user-agent always travel to the job; the
        // job persists the analytics `meta.ip_address` only when the form's
        // ip_tracking feature is on, while the secure-signature evidence bundle
        // (written only for signed submissions) always records the signing
        // context so a digital signature carries its legal/audit weight.
        unset($submissionData['submitter_ip'], $submissionData['submitter_user_agent']);
        $submissionData['submitter_ip'] = $request->ip();
        $submissionData['submitter_user_agent'] = $request->userAgent();

        // Intent-to-sign consent record + signing-journey audit trail are
        // produced in the signer's browser and arrive outside the validated
        // form fields, so re-attach them from the raw request (they are
        // validated/sanitised later by the SignatureEvidenceBuilder and only
        // persisted for signed submissions). Carried through here the same way
        // the signing context is, so a complete submission keeps them.
        if (is_array($request->input('signature_consent'))) {
            $submissionData['signature_consent'] = $request->input('signature_consent');
        }
        if (is_array($request->input('signature_audit_trail'))) {
            $submissionData['signature_audit_trail'] = $request->input('signature_audit_trail');
        }
        if (is_array($request->input('signature_identity'))) {
            $submissionData['signature_identity'] = $request->input('signature_identity');
        }
        // The stamps signed over travel with a finished response only, and
        // are checked again and re-encoded before anything is stored.
        if (!$isPartial && is_array($request->input('signature_stamps'))) {
            $submissionData['signature_stamps'] = $request->input('signature_stamps');
        } else {
            unset($submissionData['signature_stamps']);
        }

        // Bulk fill invite. Arrives outside the validated fields for the same
        // reason the signature evidence does — it is not a form field, it is
        // proof of *which seat in a batch* this response came from. Carried to
        // the job so the recipient row can be marked answered inside the same
        // transaction that writes the submission; a batch showing someone as
        // outstanding after they replied is how people get chased twice.
        if (is_string($request->input('bulk_invite_token'))) {
            $submissionData['bulk_invite_token'] = $request->input('bulk_invite_token');
        }

        // Personal fill link (Formy for Fireberry and the external API). Like
        // the bulk invite, proof of which link this response answers, carried
        // outside the validated fields so it never becomes an answer.
        if (is_string($request->input(\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY))) {
            $submissionData[\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY] =
                $request->input(\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY);
        }

        // Handle partial submissions
        if ($isPartial) {
            try {
                return $request->savesForLater()
                    ? $this->saveForLater($request, $submissionData, $form)
                    : $this->handlePartialSubmissions($submissionData, $form);
            } catch (PlanLimitException $refusal) {
                return $this->refuseRespondent($form, $refusal);
            }
        }

        // Create the job with all data (including metadata)
        $job = new StoreFormSubmissionJob($form, $submissionData);
        if ($evidenceDecision?->isProtectedAvailable() && is_array($evidenceBindingClaims)) {
            $job->withProtectedEvidence($evidenceDecision, $evidenceBindingClaims);
        }

        // Process the submission
        $payment = null;
        // A repeated send is answered with what it stored, so it never waits
        // in the queue: only a first try may be accepted unseen.
        // So is a send that names its response (the edit of a sent response,
        // or the send that finishes a saved draft): it may only change that
        // response under its lock, in this request.
        if ($evidenceDecision?->isProtectedAvailable() || $form->document_template !== null
            || $sendKey?->isRetry() || $landedSubmissionId !== null
            || isset($submissionData['submission_id'])
            || $formSubmissionProcessor->shouldProcessSynchronously($form)) {
            try {
                $job->handle();
            } catch (EvidenceUnavailable) {
                return $this->error([
                    'code' => 'evidence_unavailable',
                    'retry_after' => 30,
                    'message' => trans('evidence.errors.evidence_unavailable'),
                ], 503)->header('Retry-After', '30');
            } catch (PlanLimitException $refusal) {
                // The job checks storage and signed usage again inside its
                // transaction; one that fills up between the checks above and
                // this write is refused here, in the same neutral words.
                return $this->refuseRespondent($form, $refusal);
            }

            $acknowledgement = $job->publicAcknowledgement();
            $rawSubmissionId = $job->matchedExistingSubmission() || ! $job->mayShowStoredResponse()
                ? null : $job->getSubmissionId();
            $payment = $job->paymentObligation();

            // Update submission data with generated values for redirect URL
            $submissionData = $job->publicResultData();
        } else {
            try {
                dispatch($job);
            } catch (PlanLimitException $refusal) {
                // A synchronous queue (the self-hosted default) runs the job
                // right here, so its refusal reaches the respondent too.
                return $this->refuseRespondent($form, $refusal);
            }
            $acknowledgement = [
                'processing_status' => 'accepted',
                'form_revision' => $expectedFormRevision,
            ];
        }

        // Accepted without the files the form asks for, because the plan
        // refuses uploads: the owner hears about it, at most weekly per form.
        app(\App\Service\Plans\UploadsUnavailableNotifier::class)->notify($form);

        if ($payment !== null) {
            // The response owes a payment: the payer goes on to the payment
            // page. The thank-you page, its redirect and its PDF wait until
            // the payment is verified (RespondentPaymentView).
            return $this->success(array_merge([
                'message' => trans('messages.public_form.submission_saved'),
                'is_first_submission' => $isFirstSubmission,
                'evidence' => $job->getEvidenceResponse(),
            ], $acknowledgement, [
                'payment' => $payment->respondentView(),
            ]))->header('Cache-Control', 'no-store');
        }

        // Return the response
        return $this->success(array_merge(
            [
            'message' => trans(($acknowledgement['processing_status'] === 'saved')
                ? 'messages.public_form.submission_saved' : 'messages.public_form.submission_accepted'),
            'is_first_submission' => $isFirstSubmission,
            'evidence' => $job->getEvidenceResponse(),
        ],
            $acknowledgement,
            $formSubmissionProcessor->getRedirectData($form, $submissionData),
            \App\Services\Pdf\ThankYouPagePdfPayload::buildPayload($form, $rawSubmissionId ?? null)
        ))
            ->header('Cache-Control', 'no-store');
    }

    /**
     * A respondent refused by the owner's plan after the signed check: told
     * in neutral words, while the owner hears about it when the workspace's
     * storage was what refused them.
     */
    private function refuseRespondent(Form $form, PlanLimitException $refusal): \Illuminate\Http\JsonResponse
    {
        app(\App\Service\Plans\StorageBlockedNotifier::class)->notify($form, $refusal);

        return RespondentPlanRefusal::response($refusal);
    }

    private function protectedConsentErrors(Request $request): array
    {
        $raw = $request->input('signature_consent');
        $errors = [];
        if (! is_array($raw) || ($raw['accepted'] ?? null) !== true) {
            $errors['signature_consent.accepted'] = [trans('validation.accepted', ['attribute' => 'signature_consent.accepted'])];
        }
        $version = is_array($raw) ? (string) ($raw['disclosure_version'] ?? '') : '';
        $locale = is_array($raw) ? (string) ($raw['agreement_locale'] ?? '') : '';
        $text = app(DisclosureRegistry::class)->text($version, $locale);
        if ($text === null) {
            if ($version === '') {
                $errors['signature_consent.disclosure_version'] = [trans('validation.required', ['attribute' => 'signature_consent.disclosure_version'])];
            }
            if ($locale === '') {
                $errors['signature_consent.agreement_locale'] = [trans('validation.required', ['attribute' => 'signature_consent.agreement_locale'])];
            }
            if ($version !== '' && $locale !== '') {
                $errors['signature_consent.disclosure_version'] = [trans('validation.in', ['attribute' => 'signature_consent.disclosure_version'])];
            }
        } else {
            $hash = is_array($raw) ? strtolower((string) ($raw['disclosure_hash'] ?? '')) : '';
            if (! hash_equals(hash('sha256', $text), $hash)) {
                $errors['signature_consent.disclosure_hash'] = [trans('validation.in', ['attribute' => 'signature_consent.disclosure_hash'])];
            }
        }
        try {
            if (! is_array($raw) || ! is_string($raw['accepted_at'] ?? null)) {
                throw new \InvalidArgumentException();
            }
            \Carbon\CarbonImmutable::parse($raw['accepted_at']);
        } catch (\Throwable) {
            $errors['signature_consent.accepted_at'] = [trans('validation.date', ['attribute' => 'signature_consent.accepted_at'])];
        }

        return $errors;
    }

    /**
     * Whether the response an earlier try of this send stored already uses a
     * signed document, counted the way the meter counts one
     * (PlanPolicy::signedSubmissionsUsed()).
     */
    private function landedOnSignedMeter(?int $landedSubmissionId): bool
    {
        return $landedSubmissionId !== null && FormSubmission::query()
            ->whereKey($landedSubmissionId)
            ->where(fn ($query) => $query
                ->where(fn ($done) => $done->where('status', FormSubmission::STATUS_COMPLETED)->where('is_signed', true))
                ->orWhereHas('participants', fn ($participants) => $participants->consumingQuota()))
            ->exists();
    }

    /**
     * Processes submission identifiers to ensure consistent format
     *
    * Resolves a public UUID only when editable or partial submissions permit
    * updating the referenced row.
     *
     * @param Request $request
     * @param array $submissionData
     * @param Form $form
     * @return array
     */
    private function processSubmissionIdentifiers(Request $request, array $submissionData, Form $form, ?int $landedSubmissionId = null): array
    {
        $submissionIdentifier = $request->get('submission_hash')
            ?? $request->get('submission_id')
            ?? ($submissionData['submission_id'] ?? null);

        if ($submissionIdentifier === null) {
            if ($request->header('If-Match') !== null || $request->input('expected_submission_revision') !== null) {
                throw new SubmissionRevisionException('submission_revision_invalid', 422);
            }
            return $submissionData;
        }
        if ($request->input('submission_hash') !== null && $request->input('submission_id') !== null
            && $request->input('submission_hash') !== $request->input('submission_id')) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }

        $canEditSubmissions = $form->editable_submissions
            && $form->workspace
            && $form->hasFeature('editable_submissions');
        $canPartialSubmit = $form->workspace && $form->acceptsPartialDrafts();

        if ($landedSubmissionId !== null && is_string($submissionIdentifier) && Str::isUuid($submissionIdentifier)
            && ($landed = SubmissionUrlService::resolveSubmission($form, $submissionIdentifier)) !== null
            && (int) $landed->id === $landedSubmissionId) {
            // A repeated edit (or the send that finished a draft) whose earlier
            // try was stored. The job decides, under the response's lock,
            // whether this try may replace it.
            $submissionData['submission_id'] = $landed->public_id;
            $submissionData['expected_submission_revision'] = SubmissionRevision::fromPublicRequest($request, $form, $landed);
            unset($submissionData['submission_hash']);

            return $submissionData;
        }

        if (!$canEditSubmissions && !$canPartialSubmit) {
            abort(403, trans('messages.public_form.editable_submission_forbidden'));
        }

        if (!is_string($submissionIdentifier) || !Str::isUuid($submissionIdentifier)) {
            abort(404, trans('messages.public_form.submission_not_found'));
        }

        $submission = SubmissionUrlService::resolveSubmission($form, $submissionIdentifier);
        if (!$submission) {
            abort(404, trans('messages.public_form.submission_not_found'));
        }

        if (!$canEditSubmissions && $submission->status !== FormSubmission::STATUS_PARTIAL) {
            abort(403, trans('messages.public_form.editable_submission_forbidden'));
        }

        // A response that is out for signature is frozen. Letting the original
        // respondent edit it through their public link would rewrite a document
        // that managers further down the chain have already signed, or are
        // reading right now — the signatures would then attest to text nobody
        // agreed to. Editing resumes once the round-trip ends.
        if ($submission->hasProtectedEvidence()) {
            abort(403, trans('evidence.errors.response_locked'));
        }
        if ($submission->isLockedForExternalWrites()) {
            abort(403, trans('messages.public_form.signing_flow_locked'));
        }
        if ($submission->isSignedForRespondent()) {
            abort(FormSubmission::signedRespondentEditRefusal($form));
        }

        $submissionData['submission_id'] = $submission->public_id;
        $submissionData['expected_submission_revision'] = SubmissionRevision::fromPublicRequest($request, $form, $submission);
        unset($submissionData['submission_hash']);

        return $submissionData;
    }

    public function fetchSubmission(Request $request, Form $form, string $submission_id)
    {
        // Ensure form is public and allows editable submissions
        if ($form->visibility !== 'public') {
            abort(404, trans('messages.public_form.not_found'));
        }
        if ($form->workspace == null || !$form->editable_submissions || !$form->hasFeature('editable_submissions')) {
            abort(403, trans('messages.public_form.editable_submission_forbidden'));
        }

        if (!Str::isUuid($submission_id)) {
            return $this->error([
                'message' => trans('messages.public_form.submission_not_found'),
            ], 404);
        }

        $submission = SubmissionUrlService::resolveSubmission($form, $submission_id);

        if (!$submission) {
            return $this->error([
                'message' => trans('messages.public_form.submission_not_found'),
            ], 404);
        }
        // Loaded here only to be edited: a signed response no longer can be.
        if ($submission->isSignedForRespondent()) {
            return FormSubmission::signedRespondentEditRefusal($form);
        }

        $submission->setRelation('form', $form);
        $resource = new FormSubmissionResource($submission);
        $resource->editablePublicResponse();

        return $this->success($resource->toArray($request))
            ->header('ETag', SubmissionRevision::publicEtag($submission))
            ->header('Cache-Control', 'no-store');
    }
}
