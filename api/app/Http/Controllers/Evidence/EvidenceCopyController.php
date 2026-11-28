<?php

namespace App\Http\Controllers\Evidence;

use App\Http\Controllers\Controller;
use App\Mail\Evidence\EvidenceCopyMail;
use App\Services\Evidence\Copies\CopyTokenService;
use App\Services\Evidence\Package\EvidencePackageBuilder;
use App\Services\Evidence\Plane\PlaneObjectReader;
use App\Models\Evidence\EvidenceDelivery;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Plane\PlaneException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class EvidenceCopyController extends Controller
{
    public function __construct(
        private CopyTokenService $copyTokens,
        private EvidencePackageBuilder $packageBuilder,
        private PlaneObjectReader $objectReader,
    ) {
    }

    public function show(string $token): JsonResponse
    {
        $delivery = $this->resolveDelivery($token);
        if ($delivery instanceof JsonResponse) {
            return $this->noStore($delivery);
        }

        $request = $delivery->evidenceRequest()->with(['form', 'submission', 'deliveries'])->firstOrFail();
        return $this->noStore(response()->json($this->copyShape($request, $delivery)));
    }

    public function package(string $token): Response|JsonResponse|StreamedResponse
    {
        $delivery = $this->resolveDelivery($token);
        if ($delivery instanceof JsonResponse) {
            return $this->noStore($delivery);
        }

        $request = $delivery->evidenceRequest()->firstOrFail();
        $this->recordAccess($delivery);

        return $this->downloadPackage($request);
    }

    public function certificate(string $token): Response|JsonResponse|StreamedResponse
    {
        $delivery = $this->resolveDelivery($token);
        if ($delivery instanceof JsonResponse) {
            return $this->noStore($delivery);
        }

        $request = $delivery->evidenceRequest()->with('objects')->firstOrFail();
        $this->recordAccess($delivery);

        return $this->downloadCertificate($request);
    }

    public function email(string $token): JsonResponse
    {
        $delivery = $this->resolveDelivery($token);
        if ($delivery instanceof JsonResponse) {
            return $this->noStore($delivery);
        }
        if ($delivery->channel !== 'session') {
            return $this->noStore($this->evidenceError('email_copy_not_allowed', 403));
        }

        $request = $delivery->evidenceRequest()->with(['submission', 'deliveries', 'form'])->firstOrFail();
        $email = $this->verifiedEmail($request);
        if ($email === null) {
            return $this->noStore($this->evidenceError('email_copy_not_allowed', 403));
        }
        if ($request->deliveries()->where('channel', 'email')->whereNull('reissued_from')->exists()) {
            return $this->noStore($this->evidenceError('email_copy_already_sent', 409));
        }

        $this->recordAccess($delivery);
        $emailToken = $this->copyTokens->issueEmail($request, $email, null, null);
        $link = rtrim((string) config('app.front_url'), '/') . '/evidence/copies/' . $emailToken;
        Mail::to($email)->locale($this->mailLocale($request))->queue(new EvidenceCopyMail($request, $link, $delivery->recipient_masked ?? $this->maskEmail($email)));

        return $this->noStore(response()->json(['sent' => true, 'recipient_masked' => $this->maskEmail($email)]));
    }

    private function resolveDelivery(string $token): EvidenceDelivery|JsonResponse
    {
        $delivery = $this->copyTokens->resolve($token);
        if (! $delivery instanceof EvidenceDelivery) {
            return $this->evidenceError('not_found', 404);
        }

        $request = $delivery->evidenceRequest;
        if ($request?->access_revoked_at !== null) {
            return $this->evidenceError('evidence_deleted', 423);
        }

        return $delivery;
    }


    private function recordAccess(EvidenceDelivery $delivery): void
    {
        $this->copyTokens->recordAccess($delivery);
    }

    private function copyShape(EvidenceRequest $request, EvidenceDelivery $delivery): array
    {
        $isCompleted = $request->status === EvidenceRequest::STATUS_COMPLETED;
        $email = $this->verifiedEmail($request);
        $emailDelivery = $request->deliveries->where('channel', 'email')->sortByDesc('created_at')->first();

        return [
            'request_id' => $request->id,
            'status' => $request->status,
            'profile' => EvidenceRequest::PROFILE_KEY_PROTECTED,
            'form_title' => $request->form?->title,
            'completed_at' => $request->completed_at?->toISOString(),
            'expires_at' => $delivery->expires_at?->toISOString(),
            'files' => [
                'package' => $isCompleted,
                'certificate' => $isCompleted && filled($request->delivery_attestation) && filled($request->certificate_digest),
            ],
            'email_copy' => [
                'available' => $delivery->channel === 'session' && $email !== null && $emailDelivery === null,
                'recipient_masked' => $email !== null ? $this->maskEmail($email) : null,
                'sent_at' => $emailDelivery?->created_at?->toISOString(),
            ],
        ];
    }

    public function downloadPackage(EvidenceRequest $request): Response|JsonResponse|StreamedResponse
    {
        if ($request->access_revoked_at !== null) {
            return $this->noStore($this->evidenceError('evidence_deleted', 423));
        }
        if ($request->status !== EvidenceRequest::STATUS_COMPLETED) {
            return $this->noStore($this->evidenceError('evidence_not_ready', 404));
        }

        try {
            $package = $this->packageBuilder->build($request);
        } catch (\Throwable $exception) {
            report($exception);
            return $this->noStore($this->evidenceError('evidence_not_ready', 404));
        }

        return response()->streamDownload(fn () => fpassthru($package->stream()), $package->filename, [
            'Content-Type' => 'application/zip',
            'Cache-Control' => 'no-store',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    public function downloadCertificate(EvidenceRequest $request): Response|JsonResponse|StreamedResponse
    {
        if ($request->access_revoked_at !== null) {
            return $this->noStore($this->evidenceError('evidence_deleted', 423));
        }
        if ($request->status !== EvidenceRequest::STATUS_COMPLETED || blank($request->certificate_digest)) {
            return $this->noStore($this->evidenceError('evidence_not_ready', 404));
        }

        $object = $request->objects->firstWhere('role', 'certificate');
        $bytes = null;
        if ($object && Storage::disk($object->disk)->exists($object->path)) {
            $bytes = Storage::disk($object->disk)->get($object->path);
        } elseif ($object) {
            try {
                $bytes = $this->objectReader->read($request->id, $object->digest);
            } catch (PlaneException $exception) {
                report($exception);
                $bytes = null;
            }
        }

        if ($bytes === null) {
            return $this->noStore($this->evidenceError('evidence_not_ready', 404));
        }

        return response($bytes, 200, [
            'Content-Type' => 'application/pdf',
            'Cache-Control' => 'no-store',
            'Referrer-Policy' => 'no-referrer',
        ]);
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

    private function evidenceError(string $code, int $status): JsonResponse
    {
        return response()->json(['message' => trans('evidence_copy.errors.' . $code), 'code' => $code], $status);
    }

    private function noStore(JsonResponse|Response|StreamedResponse $response): JsonResponse|Response|StreamedResponse
    {
        $response->headers->set('Cache-Control', 'no-store');
        $response->headers->set('Referrer-Policy', 'no-referrer');

        return $response;
    }
}
