<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Exceptions\PlanLimitException;
use App\Jobs\AnnualReport\DeliverAnnualReportCopiesJob;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignerBlockedNotifier;
use App\Services\Pdf\FormDocumentTemplate;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signature\SignerVerificationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\URL;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Throwable;

/**
 * The signer's side of an annual report, in the order the rules ask for it:
 *
 * 1. The link opens a page that shows who is asking and nothing about the
 *    report (2.2.3).
 * 2. The signer proves themselves first — a one-time code sent to the contact
 *    details the representative gave, and/or a detail agreed in advance
 *    (2.2.3, 2.3.1). Only then does the server issue a session.
 * 3. With that session, and only with it, the server releases the report: the
 *    field definitions, and a short-lived link to the PDF bytes (2.3.1, 2.3.2).
 * 4. The signer confirms they read it (2.3.3), and signs by drawing (2.4.1).
 * 5. The response is stored by the ordinary pipeline with the signing path
 *    sealed into its evidence; the signed PDF goes to both parties and can be
 *    downloaded at once (2.4.2, 2.4.3).
 *
 * Every step, refused ones included, is an event in the request's log.
 */
final class AnnualReportSigning
{
    public const ACCESS_HEADER = 'X-Annual-Report-Access';

    public const STATE_AWAITING = 'awaiting_verification';
    public const STATE_VERIFIED = 'verified';
    public const STATE_LOCKED = 'locked';

    public function __construct(
        private readonly AnnualReportEventLog $log,
        private readonly AnnualReportAccessToken $tokens,
        private readonly AnnualReportStatements $statements,
        private readonly SignerIdentityVerifier $verifier,
    ) {
    }

    /**
     * The session the request's access header proves, when it is genuine,
     * current and for the request's latest verification; null otherwise.
     *
     * @return array<string,mixed>|null
     */
    public function session(AnnualReportRequest $request, Request $http): ?array
    {
        $payload = $this->tokens->verify($http->header(self::ACCESS_HEADER), $request);
        if ($payload === null) {
            return null;
        }
        $current = (string) (($request->identity_verification ?? [])['session_id'] ?? '');

        // One live session per request: a newer verification (another device,
        // a new browser session) ends the older one.
        return $current !== '' && hash_equals($current, $payload['sid']) ? $payload : null;
    }

    public function stateName(AnnualReportRequest $request, ?array $session): string
    {
        // A verified session outranks a lock: wrong guesses by whoever else
        // holds the link must not throw the signer out halfway through.
        return match (true) {
            $request->isCancelled() => AnnualReportRequest::STATUS_CANCELLED,
            $request->isSigned() => AnnualReportRequest::STATUS_SIGNED,
            $request->isExpired() => AnnualReportRequest::STATUS_EXPIRED,
            $session !== null => self::STATE_VERIFIED,
            $request->isLocked() => self::STATE_LOCKED,
            default => self::STATE_AWAITING,
        };
    }

    /**
     * What the page may show before the document: who is asking, how to get
     * in, and where the request stands. Never the title, the client's name,
     * the file name or anything from the report.
     *
     * @return array<string,mixed>
     */
    public function state(AnnualReportRequest $request, ?array $session, Request $http): array
    {
        if ($session === null && ! $request->isCancelled()) {
            $this->recordOpen($request, $http);
        }
        $request->loadMissing(['creator', 'workspace']);
        $methods = [];
        if ($request->usesOtp()) {
            $methods[] = 'otp';
        }
        if ($request->usesPasscode()) {
            $methods[] = 'passcode';
        }
        $sms = $request->delivery_channel === AnnualReportRequest::CHANNEL_SMS;

        return [
            'state' => $this->stateName($request, $session),
            'sender' => [
                'name' => AnnualReportInvitation::senderName($request),
                'office' => AnnualReportInvitation::officeName($request),
            ],
            'tax_year' => $request->tax_year,
            'identity' => [
                'methods' => $methods,
                'channel' => $sms ? 'sms' : 'email',
                'destination_hint' => $sms
                    ? AnnualReportRequests::maskPhone($request->client_phone)
                    : AnnualReportRequests::maskEmail($request->client_email),
                'passcode_hint' => $request->usesPasscode() ? $request->passcode_hint : null,
                'verified' => $session !== null,
            ],
            'locked_until' => $request->isLocked() ? $request->locked_until?->toIso8601String() : null,
            'signed_at' => $request->signed_at?->toIso8601String(),
        ];
    }

    /**
     * Send the one-time code, to the address or number the representative
     * gave — never one from the request.
     *
     * @return array{channel:string,destination_hint:?string,expires_in:int}
     *
     * @throws SignerVerificationException on the resend cooldown
     */
    public function requestCode(AnnualReportRequest $request, Request $http): array
    {
        $form = $this->form($request);
        $sms = $request->delivery_channel === AnnualReportRequest::CHANNEL_SMS;
        $context = AnnualReportEventLog::context($http);

        try {
            $result = $this->verifier->requestCode(
                $form,
                $request->client_email,
                $sms ? 'sms' : null,
                $sms ? $request->client_phone : null,
            );
        } catch (SignerVerificationException $exception) {
            $this->log->append($request, 'code_send_refused', AnnualReportEvent::ACTOR_SIGNER, $context, [
                'reason' => $exception->reason,
            ]);
            throw $exception;
        }

        $destination = $result['channel'] === 'email'
            ? AnnualReportRequests::maskEmail($request->client_email)
            : AnnualReportRequests::maskPhone($request->client_phone);
        $this->log->append($request, 'code_sent', AnnualReportEvent::ACTOR_SIGNER, $context, [
            'channel' => $result['channel'],
            'destination' => $destination,
            'expires_in' => (int) $result['expires_in'],
        ]);

        return [
            'channel' => $result['channel'],
            'destination_hint' => $destination,
            'expires_in' => (int) $result['expires_in'],
        ];
    }

    /**
     * Check the pre-agreed detail and/or the one-time code; on success, start
     * a session. A wrong pre-agreed detail counts towards a temporary lock.
     *
     * @return array{access_token:string,expires_in:int,state:string}
     *
     * @throws ValidationException|AnnualReportPasscodeRejectedException|AnnualReportLockedException|SignerVerificationException
     */
    public function verify(AnnualReportRequest $request, Request $http, ?string $code, ?string $passcode): array
    {
        $context = AnnualReportEventLog::context($http);
        $methods = [];
        $channel = null;

        if ($request->usesPasscode()) {
            if ($passcode === null || trim($passcode) === '') {
                throw ValidationException::withMessages(['passcode' => trans('annual_report.errors.passcode_required')]);
            }
            if ($request->usesOtp() && ($code === null || trim($code) === '')) {
                throw ValidationException::withMessages(['code' => trans('annual_report.errors.code_required')]);
            }
            $this->checkPasscode($request, $passcode, $context);
            $methods[] = 'passcode';
        }

        if ($request->usesOtp()) {
            if ($code === null || trim($code) === '') {
                throw ValidationException::withMessages(['code' => trans('annual_report.errors.code_required')]);
            }
            try {
                $confirmation = $this->verifier->confirmCode($this->form($request), $request->client_email, trim($code));
            } catch (SignerVerificationException $exception) {
                $this->log->append($request, 'code_failed', AnnualReportEvent::ACTOR_SIGNER, $context, [
                    'reason' => $exception->reason,
                ]);
                throw $exception;
            }
            $channel = $confirmation['channel'];
            array_unshift($methods, $channel . '_otp');
        }

        $issued = $this->tokens->issue($request, $methods);
        $now = now();

        DB::transaction(function () use ($request, $issued, $methods, $channel, $context, $now) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            $sms = $channel === 'sms';
            $record = array_filter([
                'session_id' => $issued['session_id'],
                'methods' => $methods,
                'channel' => $channel,
                'destination' => $channel === null ? null : ($sms
                    ? AnnualReportRequests::maskPhone($locked->client_phone)
                    : AnnualReportRequests::maskEmail($locked->client_email)),
                'verified_at' => $now->toIso8601String(),
                'ip' => $context['ip'],
                'user_agent' => $context['user_agent'],
            ], fn ($value) => $value !== null);
            if ($locked->isSigned()) {
                // Coming back for the signed copy: the verification that led to
                // the signature stays on record; only the live session moves.
                $kept = (array) ($locked->identity_verification ?? []);
                $kept['session_id'] = $record['session_id'];
                $kept['after_signing'] = array_diff_key($record, ['session_id' => true]);
                $record = $kept;
            }
            // A lock set while this attempt ran comes from someone else's wrong
            // guesses; a success here does not lift it.
            $keepLock = $locked->isLocked();
            $locked->forceFill([
                'status' => in_array($locked->status, [AnnualReportRequest::STATUS_SENT, AnnualReportRequest::STATUS_OPENED], true)
                    ? AnnualReportRequest::STATUS_VERIFIED
                    : $locked->status,
                'verified_at' => $locked->verified_at ?? $now,
                'passcode_failures' => $keepLock ? (int) $locked->passcode_failures : 0,
                'locked_until' => $keepLock ? $locked->locked_until : null,
                'identity_verification' => $record,
            ])->save();
            $request->setRawAttributes($locked->getAttributes(), true);
        });

        if ($channel !== null) {
            $this->log->append($request, 'code_verified', AnnualReportEvent::ACTOR_SIGNER, $context, [
                'channel' => $channel,
                'session' => substr($issued['session_id'], 0, 8),
            ]);
        }

        return [
            'access_token' => $issued['token'],
            'expires_in' => $issued['expires_in'],
            'state' => $request->isSigned() ? AnnualReportRequest::STATUS_SIGNED : self::STATE_VERIFIED,
        ];
    }

    /**
     * The report, for a verified session: the definition, the read
     * confirmation's exact wording, and a short-lived link to the PDF bytes.
     *
     * @return array<string,mixed>
     *
     * @throws AnnualReportDocumentChangedException
     */
    public function document(AnnualReportRequest $request, array $session, Request $http): array
    {
        $form = $this->form($request);
        $this->assertDocumentUnchanged($request, $form, $session, $http);

        $descriptor = FormDocumentTemplate::descriptor($form);
        $descriptor['source_url'] = rtrim((string) config('app.url'), '/') . URL::temporarySignedRoute(
            'annual-report-sources.show',
            now()->addMinutes(15),
            ['annualReport' => $request->uuid, 'session' => $session['sid']],
            false,
        );

        $opened = DB::transaction(function () use ($request, $session) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            $verification = (array) ($locked->identity_verification ?? []);
            if (($verification['session_id'] ?? null) !== $session['sid'] || ! empty($verification['document_opened_at'])) {
                return false;
            }
            $verification['document_opened_at'] = now()->toIso8601String();
            $locked->forceFill(['identity_verification' => $verification])->save();
            $request->setRawAttributes($locked->getAttributes(), true);

            return true;
        });
        if ($opened) {
            $this->log->append($request, 'document_opened', AnnualReportEvent::ACTOR_SIGNER, AnnualReportEventLog::context($http), [
                'source_sha256' => $request->source_sha256,
                'page_count' => (int) $request->source_page_count,
                'session' => substr((string) $session['sid'], 0, 8),
            ]);
        }

        $field = AnnualReportFormTemplate::signatureField($form);
        $statement = $this->statements->readConfirmation();
        $read = (array) ($request->read_confirmation ?? []);
        $confirmed = ($read['session_id'] ?? null) === $session['sid'];
        $request->loadMissing(['creator', 'workspace']);

        return [
            'form_title' => $request->tax_year
                ? trans('annual_report.form.signed_title_with_year', ['year' => $request->tax_year], 'he')
                : trans('annual_report.form.signed_title', [], 'he'),
            'client_name' => $request->client_name,
            'sender' => [
                'name' => AnnualReportInvitation::senderName($request),
                'office' => AnnualReportInvitation::officeName($request),
            ],
            'document_template' => $descriptor,
            'fields' => [[
                'id' => $field['id'],
                'type' => 'signature',
                'name' => $field['name'] ?? trans('annual_report.form.signature_label', [], 'he'),
                'required' => true,
            ]],
            'signature_field_id' => $field['id'],
            'read_confirmation' => [
                'version' => $statement['version'],
                'text' => $statement['text'],
                'sha256' => $statement['sha256'],
                'confirmed' => $confirmed,
                'confirmed_at' => $confirmed ? ($read['confirmed_at'] ?? null) : null,
            ],
        ];
    }

    /**
     * The PDF bytes behind the signed source link, after their integrity check.
     */
    public function source(AnnualReportRequest $request, string $sessionId, Request $http): string
    {
        $current = (string) (($request->identity_verification ?? [])['session_id'] ?? '');
        if ($current === '' || ! hash_equals($current, $sessionId) || ! $request->isSignable()) {
            abort(403);
        }
        $form = $this->form($request);
        $template = $form->document_template;
        if (! is_array($template) || ($template['sha256'] ?? null) !== $request->source_sha256) {
            abort(409, trans('annual_report.errors.document_changed'));
        }
        $bytes = FormDocumentTemplate::readSource($template);

        if (Cache::add('annual-report:served:' . $request->id . ':' . $sessionId, 1, 60)) {
            $this->log->append($request, 'document_source_served', AnnualReportEvent::ACTOR_SIGNER, AnnualReportEventLog::context($http), [
                'source_sha256' => $request->source_sha256,
                'session' => substr($sessionId, 0, 8),
            ]);
        }

        return $bytes;
    }

    /**
     * "קראתי את המסמך" (2.3.3), recorded against this session, with the exact
     * wording's digest and the server's time.
     *
     * @return array{confirmed_at:string}
     */
    public function confirmRead(AnnualReportRequest $request, array $session, Request $http, array $input): array
    {
        $verification = (array) ($request->identity_verification ?? []);
        if (empty($verification['document_opened_at'])) {
            throw ValidationException::withMessages(['read_confirmation' => trans('annual_report.errors.document_not_opened')]);
        }
        $statement = $this->statements->readConfirmation();
        if (($input['version'] ?? null) !== $statement['version']
            || ! hash_equals($statement['sha256'], strtolower((string) ($input['sha256'] ?? '')))
            || ! hash_equals((string) $request->source_sha256, strtolower((string) ($input['document_sha256'] ?? '')))) {
            throw ValidationException::withMessages(['read_confirmation' => trans('annual_report.errors.read_confirmation_mismatch')]);
        }

        $context = AnnualReportEventLog::context($http);
        $confirmedAt = now()->toIso8601String();
        $request->forceFill(['read_confirmation' => array_filter([
            'session_id' => $session['sid'],
            'version' => $statement['version'],
            'text' => $statement['text'],
            'sha256' => $statement['sha256'],
            'document_sha256' => $request->source_sha256,
            'confirmed_at' => $confirmedAt,
            'ip' => $context['ip'],
            'user_agent' => $context['user_agent'],
        ], fn ($value) => $value !== null)])->save();

        $this->log->append($request, 'read_confirmed', AnnualReportEvent::ACTOR_SIGNER, $context, [
            'version' => $statement['version'],
            'sha256' => $statement['sha256'],
            'document_sha256' => (string) $request->source_sha256,
            'session' => substr((string) $session['sid'], 0, 8),
        ]);

        return ['confirmed_at' => $confirmedAt];
    }

    /**
     * Sign: the ordinary response pipeline, with the signing path sealed into
     * the evidence. One signature per request; the form takes one response.
     *
     * @return array{state:string,reference:string,signed_at:?string}
     */
    public function sign(AnnualReportRequest $request, array $session, Request $http, array $input): array
    {
        $context = AnnualReportEventLog::context($http);
        $lock = Cache::lock('annual-report:sign:' . $request->id, 120);
        if (! $lock->get()) {
            throw new AnnualReportConflictException('signing', trans('annual_report.errors.signing_in_progress'));
        }

        try {
            $request = AnnualReportRequest::query()->whereKey($request->id)->firstOrFail();
            if (! $request->isSignable()) {
                throw new AnnualReportConflictException($this->stateName($request, $session));
            }
            $form = $this->form($request);
            $this->assertDocumentUnchanged($request, $form, $session, $http);

            $read = (array) ($request->read_confirmation ?? []);
            if (($read['session_id'] ?? null) !== $session['sid']
                || ($read['document_sha256'] ?? null) !== $request->source_sha256) {
                $this->reject($request, $context, 'read_confirmation');
                throw ValidationException::withMessages(['read_confirmation' => trans('annual_report.errors.read_confirmation')]);
            }

            $signature = $input['signature'] ?? null;
            if (! is_string($signature) || $signature === '') {
                $this->reject($request, $context, 'signature_missing');
                throw ValidationException::withMessages(['signature' => trans('annual_report.errors.signature_required')]);
            }
            // Drawn only (2.4.1): the pad's PNG. No typed name, no uploaded file.
            if (! preg_match('/\Adata:image\/png;base64,[A-Za-z0-9+\/]+={0,2}\z/', $signature) || strlen($signature) > 1_500_000) {
                $this->reject($request, $context, 'signature_invalid');
                throw ValidationException::withMessages(['signature' => trans('annual_report.errors.signature_invalid')]);
            }
            $consent = is_array($input['consent'] ?? null) ? $input['consent'] : null;
            if ($consent === null || ! filter_var($consent['accepted'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
                $this->reject($request, $context, 'consent_missing');
                throw ValidationException::withMessages(['signature_consent' => trans('annual_report.errors.consent_required')]);
            }

            $field = AnnualReportFormTemplate::signatureField($form);
            $data = [
                $field['id'] => $signature,
                'document_template_hash' => $input['document_template_hash'] ?? null,
                'signature_consent' => $consent,
                'submitter_ip' => $context['ip'],
                'submitter_user_agent' => $context['user_agent'],
                'expected_form_revision' => $form->definition_revision,
            ];
            try {
                // The reviewed document version, the source bytes' integrity,
                // consent and the signature image's actual bytes.
                FormDocumentTemplate::assertSubmission($form, $data);
            } catch (ValidationException $exception) {
                $this->reject($request, $context, implode(',', array_keys($exception->errors())));
                throw $exception;
            }

            if ($form->workspace !== null) {
                try {
                    PlanPolicy::assertCanSubmitSigned($form->workspace, 1);
                } catch (PlanLimitException $refusal) {
                    app(SignerBlockedNotifier::class)->notify($form, $refusal);
                    $this->reject($request, $context, 'plan_limit');
                    throw new AnnualReportUnavailableException(trans('annual_report.errors.signing_unavailable'));
                }
            }

            $this->log->append($request, 'signature_submitted', AnnualReportEvent::ACTOR_SIGNER, $context, [
                'signature_sha256' => hash('sha256', $signature),
                'consent_version' => is_string($consent['disclosure_version'] ?? null) ? $consent['disclosure_version'] : null,
                'consent_sha256' => is_string($consent['disclosure_hash'] ?? null) ? $consent['disclosure_hash'] : null,
                'document_sha256' => (string) $request->source_sha256,
                'session' => substr((string) $session['sid'], 0, 8),
            ]);

            // The signing path is read in one piece under the row lock: the
            // session that confirmed reading is still the live one, and the
            // event log's entries match its tip.
            $evidence = DB::transaction(function () use ($request, $session) {
                $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
                $current = (string) (($locked->identity_verification ?? [])['session_id'] ?? '');
                $read = (array) ($locked->read_confirmation ?? []);
                if ($current === '' || ! hash_equals($current, (string) $session['sid'])
                    || ($read['session_id'] ?? null) !== $session['sid']) {
                    return null;
                }
                $request->setRawAttributes($locked->getAttributes(), true);

                return AnnualReportEvidence::build($request, $this->log->snapshot($request));
            });
            if ($evidence === null) {
                // Verified again elsewhere while this signature was on its way.
                $this->reject($request, $context, 'session_replaced');
                abort(response()->json([
                    'state' => 'verification_required',
                    'message' => trans('annual_report.errors.verification_required'),
                ], 401));
            }
            $job = (new StoreFormSubmissionJob($form, $data))
                ->withAnnualReportEvidence($evidence, AnnualReportEvidence::identityRecord($request));
            try {
                $job->handle();
            } catch (PlanLimitException $refusal) {
                app(SignerBlockedNotifier::class)->notify($form, $refusal);
                $this->reject($request, $context, 'plan_limit');
                throw new AnnualReportUnavailableException(trans('annual_report.errors.signing_unavailable'));
            } catch (Throwable $exception) {
                $this->reject($request, $context, $exception instanceof ValidationException
                    ? implode(',', array_keys($exception->errors()))
                    : 'store_failed');
                throw $exception;
            }

            $submission = $job->committedSubmission();
            $signedAt = $submission->meta['signature_evidence']['signed_at'] ?? now()->toIso8601String();
            DB::transaction(function () use ($request, $submission, $signedAt) {
                $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
                $locked->forceFill([
                    'status' => AnnualReportRequest::STATUS_SIGNED,
                    'signed_at' => $signedAt,
                    'form_submission_id' => $submission->id,
                ])->save();
            });
            $this->log->append($request, 'signed', AnnualReportEvent::ACTOR_SIGNER, $context, [
                'reference' => (string) $submission->public_id,
                'answers_sha256' => (string) ($submission->meta['signature_evidence']['document_hash'] ?? ''),
                'source_sha256' => (string) $request->source_sha256,
            ]);

            // A failed delivery must never turn a stored signature into an
            // error for the signer: on a synchronous queue the job runs right
            // here. It is retried by the queue elsewhere, and logged either way.
            try {
                DeliverAnnualReportCopiesJob::dispatch($request->id);
            } catch (Throwable $exception) {
                report($exception);
            }

            return [
                'state' => AnnualReportRequest::STATUS_SIGNED,
                'reference' => (string) $submission->public_id,
                'signed_at' => is_string($signedAt) ? $signedAt : null,
            ];
        } finally {
            $lock->release();
        }
    }

    /**
     * A signature whose response committed while its request was never marked
     * signed: the process died in between (an inline queue rendering past a
     * time limit, a worker killed mid-request). The sealed evidence names the
     * request, so the record heals itself the next time anyone looks.
     */
    public function reconcile(AnnualReportRequest $request): AnnualReportRequest
    {
        if ($request->status !== AnnualReportRequest::STATUS_VERIFIED || $request->form_submission_id !== null) {
            return $request;
        }
        $submission = FormSubmission::query()
            ->where('form_id', $request->form_id)
            ->where('is_signed', true)
            ->orderByDesc('id')
            ->first();
        if ($submission === null
            || ($submission->meta['signature_evidence']['annual_report']['reference'] ?? null) !== $request->uuid) {
            return $request;
        }

        $signedAt = $submission->meta['signature_evidence']['signed_at'] ?? now()->toIso8601String();
        $healed = DB::transaction(function () use ($request, $submission, $signedAt) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            if ($locked->status === AnnualReportRequest::STATUS_SIGNED) {
                return false;
            }
            $locked->forceFill([
                'status' => AnnualReportRequest::STATUS_SIGNED,
                'signed_at' => $signedAt,
                'form_submission_id' => $submission->id,
            ])->save();

            return true;
        });
        $request->refresh();
        if ($healed) {
            $this->log->append($request, 'signed', AnnualReportEvent::ACTOR_SYSTEM, [], [
                'reference' => (string) $submission->public_id,
                'answers_sha256' => (string) ($submission->meta['signature_evidence']['document_hash'] ?? ''),
                'source_sha256' => (string) $request->source_sha256,
                'reconciled' => true,
            ]);
            try {
                DeliverAnnualReportCopiesJob::dispatch($request->id);
            } catch (Throwable $exception) {
                report($exception);
            }
        }

        return $request;
    }

    /** Is the signed copy ready to download? */
    public function signedPdfReady(AnnualReportRequest $request): bool
    {
        $submission = $this->signedSubmission($request);

        return $submission !== null && SignedPdfArtifact::verification($submission)['status'] === 'verified';
    }

    /**
     * The signed PDF's bytes for a download, generating it first when the
     * queue has not yet. The download is an event, by whichever party made it.
     *
     * @param  array{ip:?string,user_agent:?string,user_id?:?int}  $context
     */
    public function signedPdf(AnnualReportRequest $request, string $actor, array $context): string
    {
        $submission = $this->signedSubmission($request);
        if ($submission === null) {
            throw new AnnualReportConflictException('not_signed', trans('annual_report.errors.not_signed'));
        }
        $artifact = SignedPdfArtifact::verification($submission);
        if ($artifact['status'] !== 'verified') {
            app(SignedPdfArtifact::class)->ensure($submission->form, $submission, app(SubmissionPdfRenderer::class));
            $submission = $submission->fresh();
        }
        $bytes = SignedPdfArtifact::readCurrentBytes($submission);
        $this->log->append($request, 'signed_copy_downloaded', $actor, $context, [
            'pdf_sha256' => hash('sha256', $bytes),
        ]);

        return $bytes;
    }

    public static function signedFileName(AnnualReportRequest $request): string
    {
        return $request->tax_year
            ? trans('annual_report.form.signed_file_name_with_year', ['year' => $request->tax_year], 'he')
            : trans('annual_report.form.signed_file_name', [], 'he');
    }

    private function signedSubmission(AnnualReportRequest $request): ?FormSubmission
    {
        if (! $request->isSigned() || $request->form_submission_id === null) {
            return null;
        }

        return FormSubmission::query()->with('form')->find($request->form_submission_id);
    }

    /**
     * One guess at the pre-agreed detail, decided under the request's row
     * lock: guesses fired in parallel are judged one after another against
     * the current lock and counter, so they cannot outnumber the allowance,
     * and a failure never lifts or shortens a lock that is already running.
     */
    private function checkPasscode(AnnualReportRequest $request, string $passcode, array $context): void
    {
        $max = max(1, (int) config('annual_report.passcode.max_failures', 5));
        $state = DB::transaction(function () use ($request, $passcode, $max) {
            $locked = AnnualReportRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            if ($locked->isLocked()) {
                $request->setRawAttributes($locked->getAttributes(), true);

                return ['outcome' => 'locked', 'locked_until' => $locked->locked_until];
            }
            if (is_string($locked->passcode_hash)
                && Hash::check(AnnualReportRequests::normalizePasscode($passcode), $locked->passcode_hash)) {
                return ['outcome' => 'verified'];
            }

            $failures = (int) $locked->passcode_failures + 1;
            $lockedUntil = $failures >= $max
                ? now()->addMinutes((int) config('annual_report.passcode.lock_minutes', 30))
                : null;
            $locked->forceFill($lockedUntil === null
                ? ['passcode_failures' => $failures]
                : ['passcode_failures' => 0, 'locked_until' => $lockedUntil])->save();
            $request->setRawAttributes($locked->getAttributes(), true);

            return ['outcome' => 'failed', 'failures' => $failures, 'locked_until' => $lockedUntil];
        });

        if ($state['outcome'] === 'locked') {
            throw new AnnualReportLockedException($state['locked_until']);
        }
        if ($state['outcome'] === 'verified') {
            $this->log->append($request, 'passcode_verified', AnnualReportEvent::ACTOR_SIGNER, $context);

            return;
        }

        $this->log->append($request, 'passcode_failed', AnnualReportEvent::ACTOR_SIGNER, $context, [
            'failures' => $state['failures'],
        ]);
        if ($state['locked_until'] !== null) {
            $this->log->append($request, 'access_locked', AnnualReportEvent::ACTOR_SYSTEM, $context, [
                'until' => $state['locked_until']->toIso8601String(),
            ]);
            throw new AnnualReportLockedException($state['locked_until']);
        }

        throw new AnnualReportPasscodeRejectedException(max(0, $max - $state['failures']));
    }

    /**
     * The form still carries the very PDF that was sent. A representative who
     * replaced it in the editor has a different document; the client is told
     * so, and the log says it was noticed.
     */
    private function assertDocumentUnchanged(AnnualReportRequest $request, Form $form, array $session, Request $http): void
    {
        $template = $form->document_template;
        $intact = is_array($template) && ($template['sha256'] ?? null) === $request->source_sha256;
        if ($intact) {
            try {
                FormDocumentTemplate::readSource($template);
            } catch (RuntimeException) {
                $intact = false;
            }
        }
        if ($intact) {
            return;
        }
        if (Cache::add('annual-report:changed:' . $request->id . ':' . $session['sid'], 1, 3600)) {
            $this->log->append($request, 'document_change_detected', AnnualReportEvent::ACTOR_SYSTEM, AnnualReportEventLog::context($http), [
                'expected_sha256' => (string) $request->source_sha256,
                'found_sha256' => is_array($template) ? (string) ($template['sha256'] ?? '') : '',
            ]);
        }

        throw new AnnualReportDocumentChangedException();
    }

    private function reject(AnnualReportRequest $request, array $context, string $reason): void
    {
        $this->log->append($request, 'signature_rejected', AnnualReportEvent::ACTOR_SYSTEM, $context, [
            'reason' => $reason,
        ]);
    }

    private function recordOpen(AnnualReportRequest $request, Request $http): void
    {
        $context = AnnualReportEventLog::context($http);
        $key = 'annual-report:opened:' . $request->id . ':' . sha1(($context['ip'] ?? '') . '|' . ($context['user_agent'] ?? ''));
        if (! Cache::add($key, 1, (int) config('annual_report.open_event_dedupe_seconds', 300))) {
            return;
        }
        if ($request->first_opened_at === null) {
            $request->forceFill([
                'first_opened_at' => now(),
                'status' => $request->status === AnnualReportRequest::STATUS_SENT
                    ? AnnualReportRequest::STATUS_OPENED
                    : $request->status,
            ])->save();
        }
        $this->log->append($request, 'link_opened', AnnualReportEvent::ACTOR_SIGNER, $context);
    }

    private function form(AnnualReportRequest $request): Form
    {
        $form = Form::query()->with('workspace')->find($request->form_id);
        if (! $form instanceof Form) {
            throw new AnnualReportConflictException('invalid');
        }

        return $form;
    }
}
