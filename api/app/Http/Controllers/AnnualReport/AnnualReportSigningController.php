<?php

declare(strict_types=1);

namespace App\Http\Controllers\AnnualReport;

use App\Http\Controllers\Controller;
use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Service\Storage\ContentDispositionBuilder;
use App\Services\AnnualReport\AnnualReportAccess;
use App\Services\AnnualReport\AnnualReportConflictException;
use App\Services\AnnualReport\AnnualReportEventLog;
use App\Services\AnnualReport\AnnualReportLockedException;
use App\Services\AnnualReport\AnnualReportSigning;
use App\Services\Signature\SignerVerificationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * The signer's side of an annual report (public: the client has no account).
 *
 * The link token in the path finds the request; it never opens the document
 * by itself. Everything past the first screen needs the access header that a
 * correct code or pre-agreed detail earns (AnnualReportSigning::verify), and
 * an unknown token is answered exactly like a rotated one.
 */
final class AnnualReportSigningController extends Controller
{
    public function __construct(
        private readonly AnnualReportSigning $signing,
        private readonly AnnualReportAccess $access,
    ) {
    }

    public function show(Request $request, string $token): JsonResponse
    {
        $item = $this->request($token);

        return $this->noStore(response()->json($this->signing->state($item, $this->signing->session($item, $request), $request)));
    }

    public function requestCode(Request $request, string $token): JsonResponse
    {
        $item = $this->request($token);
        $this->assertCanVerify($item);
        if (! $item->usesOtp()) {
            return $this->noStore(response()->json(['message' => trans('annual_report.errors.code_not_used')], 422));
        }

        try {
            $result = $this->signing->requestCode($item, $request);
        } catch (SignerVerificationException $exception) {
            return $this->verificationError($exception);
        }

        return $this->noStore(response()->json($result));
    }

    public function verify(Request $request, string $token): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:12'],
            'passcode' => ['nullable', 'string', 'max:' . (int) config('annual_report.passcode.max_length', 64)],
        ]);
        $item = $this->request($token);
        $this->assertCanVerify($item);

        try {
            $result = $this->signing->verify($item, $request, $validated['code'] ?? null, $validated['passcode'] ?? null);
        } catch (SignerVerificationException $exception) {
            return $this->verificationError($exception, 'code');
        }

        return $this->noStore(response()->json($result));
    }

    public function document(Request $request, string $token): JsonResponse
    {
        [$item, $session] = $this->session($request, $token);
        if (! $item->isSignable()) {
            throw new AnnualReportConflictException($this->signing->stateName($item, $session));
        }

        return $this->noStore(response()->json($this->signing->document($item, $session, $request)));
    }

    public function confirmRead(Request $request, string $token): JsonResponse
    {
        $validated = $request->validate([
            'version' => ['required', 'string', 'max:80'],
            'sha256' => ['required', 'string', 'size:64'],
            'document_sha256' => ['required', 'string', 'size:64'],
        ]);
        [$item, $session] = $this->session($request, $token);
        if (! $item->isSignable()) {
            throw new AnnualReportConflictException($this->signing->stateName($item, $session));
        }

        return $this->noStore(response()->json($this->signing->confirmRead($item, $session, $request, $validated)));
    }

    public function sign(Request $request, string $token): JsonResponse
    {
        $validated = $request->validate([
            'signature' => ['nullable', 'string', 'max:1500000'],
            'document_template_hash' => ['nullable', 'string', 'size:64'],
            'consent' => ['nullable', 'array'],
            'consent.accepted' => ['nullable', 'boolean'],
            'consent.disclosure_version' => ['nullable', 'string', 'max:60'],
            'consent.disclosure_hash' => ['nullable', 'string', 'max:64'],
            'consent.agreement_locale' => ['nullable', 'string', 'max:10'],
            'consent.accepted_at' => ['nullable', 'string', 'max:40'],
        ]);
        [$item, $session] = $this->session($request, $token);

        return $this->noStore(response()->json($this->signing->sign($item, $session, $request, $validated)));
    }

    public function signedPdfStatus(Request $request, string $token): JsonResponse
    {
        [$item] = $this->session($request, $token);

        return $this->noStore(response()->json(['ready' => $this->signing->signedPdfReady($item)]));
    }

    public function signedPdf(Request $request, string $token): Response
    {
        [$item] = $this->session($request, $token);
        if (! $item->isSigned()) {
            throw new AnnualReportConflictException($item->displayStatus(), trans('annual_report.errors.not_signed'));
        }
        $bytes = $this->signing->signedPdf($item, AnnualReportEvent::ACTOR_SIGNER, AnnualReportEventLog::context($request));

        return response($bytes, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => ContentDispositionBuilder::attachment(AnnualReportSigning::signedFileName($item)),
            'Cache-Control' => 'private, max-age=0, no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    /**
     * The original PDF, behind a short-lived signed link minted only for a
     * verified session (AnnualReportSigning::document).
     */
    public function source(Request $request, string $annualReport): Response
    {
        abort_unless($this->access->modeEnabled(), 404);
        $validated = $request->validate(['session' => ['required', 'string', 'size:32']]);
        $item = AnnualReportRequest::query()->where('uuid', strtolower($annualReport))->first();
        abort_if($item === null, 404);
        $bytes = $this->signing->source($item, $validated['session'], $request);

        return response($bytes, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => ContentDispositionBuilder::attachment((string) $item->source_file_name),
            'Cache-Control' => 'private, max-age=0, no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    private function request(string $token): AnnualReportRequest
    {
        if (! $this->access->modeEnabled()) {
            abort(response()->json(['state' => 'unavailable', 'message' => trans('annual_report.errors.unavailable')], 503));
        }
        $item = AnnualReportRequest::findByToken($token);
        if ($item === null) {
            abort(response()->json(['state' => 'invalid'], 404));
        }

        return $this->signing->reconcile($item);
    }

    /**
     * @return array{0:AnnualReportRequest,1:array<string,mixed>}
     */
    private function session(Request $request, string $token): array
    {
        $item = $this->request($token);
        $session = $this->signing->session($item, $request);
        if ($session === null) {
            abort(response()->json([
                'state' => 'verification_required',
                'message' => trans('annual_report.errors.verification_required'),
            ], 401));
        }

        return [$item, $session];
    }

    /** Verifying again after signing is allowed: it is how the signer downloads their copy. */
    private function assertCanVerify(AnnualReportRequest $item): void
    {
        if ($item->isCancelled() || $item->isExpired()) {
            throw new AnnualReportConflictException($item->displayStatus());
        }
        if ($item->isLocked()) {
            throw new AnnualReportLockedException($item->locked_until);
        }
    }

    private function verificationError(SignerVerificationException $exception, ?string $field = null): JsonResponse
    {
        $status = $exception->reason === SignerVerificationException::REASON_COOLDOWN ? 429 : 422;
        $message = trans('messages.signer_verification.' . $exception->reason);
        $payload = ['reason' => $exception->reason, 'message' => $message];
        if ($field !== null && $status === 422) {
            $payload['errors'] = [$field => [$message]];
        }
        if ($exception->retryAfter !== null) {
            $payload['retry_after'] = $exception->retryAfter;
        }

        return $this->noStore(response()->json($payload, $status));
    }

    private function noStore($response)
    {
        return $response->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer');
    }
}
