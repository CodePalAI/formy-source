<?php

namespace App\Http\Controllers\Evidence;

use App\Http\Controllers\Controller;
use App\Mail\Evidence\EvidenceCopyMail;
use App\Services\Evidence\Copies\CopyTokenService;
use App\Services\Evidence\Processing\EvidenceProcessor;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Services\Evidence\Support\EvidenceActor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SubmissionEvidenceController extends Controller
{
    public function __construct(
        private CopyTokenService $copyTokens,
        private EvidenceProcessor $processor,
        private EvidenceCopyController $copyController,
    ) {
    }

    public function show(Form $form, FormSubmission $submission): JsonResponse
    {
        $this->assertBelongs($form, $submission);
        $this->authorize('view', $form);
        $request = $submission->evidenceRequest()->with(['form', 'submission'])->first();
        if (! $request || $request->profile !== EvidenceRequest::PROFILE_PROTECTED) {
            return response()->json(['profile' => EvidenceRequest::PROFILE_KEY_STANDARD]);
        }

        return response()->json($this->shape($request, $this->canUpdate($form)));
    }

    public function package(Form $form, FormSubmission $submission): Response|JsonResponse|StreamedResponse
    {
        $this->assertBelongs($form, $submission);
        $this->authorize('view', $form);
        $request = $this->protectedRequest($submission);

        return $this->copyController->downloadPackage($request);
    }

    public function certificate(Form $form, FormSubmission $submission): Response|JsonResponse|StreamedResponse
    {
        $this->assertBelongs($form, $submission);
        $this->authorize('view', $form);
        $request = $this->protectedRequest($submission);

        return $this->copyController->downloadCertificate($request->load('objects'));
    }

    public function copyLinks(Form $form, FormSubmission $submission): JsonResponse
    {
        $this->assertBelongs($form, $submission);
        $this->authorize('update', $form);
        $request = $this->protectedRequest($submission);
        if ($request->status !== EvidenceRequest::STATUS_COMPLETED) {
            abort(404);
        }
        $email = $this->verifiedEmail($request);
        if ($email === null) {
            return response()->json(['message' => trans('evidence_copy.errors.email_copy_not_allowed'), 'code' => 'email_copy_not_allowed'], 422);
        }

        $latest = $request->deliveries()->where('channel', 'email')->latest()->first();
        $request->deliveries()->where('channel', 'email')->whereNull('revoked_at')->update(['revoked_at' => now()]);
        $token = $this->copyTokens->issueEmail($request, $email, $latest?->id, 'user:' . auth()->id());
        $link = rtrim((string) config('app.front_url'), '/') . '/evidence/copies/' . $token;
        Mail::to($email)->locale($this->mailLocale($request))->queue(new EvidenceCopyMail($request, $link, $this->maskEmail($email)));

        return response()->json(['sent' => true, 'recipient_masked' => $this->maskEmail($email)]);
    }

    public function cancel(Form $form, FormSubmission $submission): JsonResponse
    {
        $this->assertBelongs($form, $submission);
        $this->authorize('update', $form);
        $request = $this->protectedRequest($submission);
        $actor = EvidenceActor::fromUser(auth()->user(), 'owner');
        $cancelled = $this->processor->cancel($request, $actor);
        if (! $cancelled) {
            return response()->json(['message' => trans('evidence_copy.errors.evidence_barrier_passed'), 'code' => 'evidence_barrier_passed'], 409);
        }

        return response()->json(['status' => EvidenceRequest::STATUS_CANCELLED]);
    }

    private function protectedRequest(FormSubmission $submission): EvidenceRequest
    {
        $request = $submission->evidenceRequest()->with(['submission', 'form', 'deliveries'])->firstOrFail();
        if ($request->access_revoked_at !== null) {
            abort(response()->json(['message' => trans('evidence_copy.errors.evidence_deleted'), 'code' => 'evidence_deleted'], 423));
        }

        return $request;
    }

    private function shape(EvidenceRequest $request, bool $canUpdate): array
    {
        $isCompleted = $request->status === EvidenceRequest::STATUS_COMPLETED;
        $identity = $request->submission?->meta['signature_evidence']['identity'] ?? [];

        return [
            'profile' => EvidenceRequest::PROFILE_KEY_PROTECTED,
            'request_id' => $request->id,
            'status' => $request->status,
            'purpose' => $request->purpose_code,
            'capacity' => $request->signer_capacity,
            'verification_channel' => is_array($identity) ? ($identity['method'] ?? 'none') : 'none',
            'recorded_at' => $request->created_at?->toISOString(),
            'completed_at' => $request->completed_at?->toISOString(),
            'files' => ['package' => $isCompleted, 'certificate' => $isCompleted && filled($request->delivery_attestation) && filled($request->certificate_digest)],
            'can_cancel' => $canUpdate && in_array($request->status, EvidenceRequest::PRE_BARRIER_STATUSES, true) && blank($request->completion_payload),
        ];
    }

    private function assertBelongs(Form $form, FormSubmission $submission): void
    {
        abort_unless((int) $submission->form_id === (int) $form->id, 404);
    }

    private function canUpdate(Form $form): bool
    {
        return auth()->user()?->can('update', $form) ?? false;
    }


    private function verifiedEmail(EvidenceRequest $request): ?string
    {
        $identity = $request->submission?->meta['signature_evidence']['identity'] ?? null;

        return is_array($identity) && ($identity['method'] ?? null) === 'email_otp' && filter_var($identity['email'] ?? null, FILTER_VALIDATE_EMAIL)
            ? strtolower((string) $identity['email'])
            : null;
    }

    private function maskEmail(string $email): string
    {
        [$local, $domain] = explode('@', $email, 2);

        return mb_substr($local, 0, 1) . '***@' . $domain;
    }

    private function mailLocale(EvidenceRequest $request): string
    {
        $locale = (string) ($request->form?->language ?? 'he');

        return in_array($locale, ['he', 'en'], true) ? $locale : 'he';
    }
}
