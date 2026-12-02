<?php

declare(strict_types=1);

namespace App\Http\Controllers\AnnualReport;

use App\Http\Controllers\Controller;
use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\FormChat\ProductAvailability;
use App\Service\Plans\EntitlementException;
use App\Service\Storage\ContentDispositionBuilder;
use App\Services\AnnualReport\AnnualReportAccess;
use App\Services\AnnualReport\AnnualReportConflictException;
use App\Services\AnnualReport\AnnualReportEventLog;
use App\Services\AnnualReport\AnnualReportPresenter;
use App\Services\AnnualReport\AnnualReportRequests;
use App\Services\AnnualReport\AnnualReportSigning;
use App\Services\AnnualReport\AnnualReportStatements;
use App\Services\Pdf\DocumentPdfGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The representative's side of annual-report remote signing: whether it is
 * available here, the list of reports sent, sending one in a single step,
 * sending again, cancelling, and the signed copy.
 *
 * Dark launch: while the gate is closed for this person every endpoint but
 * `access` answers 404, as though the mode did not exist.
 */
final class AnnualReportController extends Controller
{
    public function __construct(
        private readonly AnnualReportAccess $access,
        private readonly AnnualReportPresenter $presenter,
    ) {
    }

    public function access(Request $request, Workspace $workspace, AnnualReportStatements $statements): JsonResponse
    {
        $user = $this->member($request, $workspace);
        $enabled = $this->access->enabledIn($user, $workspace);

        return response()->json([
            'enabled' => $enabled,
            'can_write' => $enabled && $this->access->canWrite($user, $workspace),
            'pdf_available' => $enabled && $this->access->pipelineAvailable(),
            'limits' => [
                'max_bytes' => DocumentPdfGateway::ANNUAL_REPORT_MAX_SOURCE_BYTES,
                'max_pages' => DocumentPdfGateway::ANNUAL_REPORT_MAX_PAGES,
                'link_ttl_days' => (int) config('annual_report.link_ttl_days', 30),
            ],
            'sms_available' => $enabled && $this->smsAvailable($workspace),
            'statements' => $enabled ? $statements->attestation() : null,
        ])->header('Cache-Control', 'no-store');
    }

    public function index(Request $request, Workspace $workspace): JsonResponse
    {
        $this->enabled($request, $workspace);
        $validated = $request->validate([
            'status' => ['nullable', Rule::in(['sent', 'opened', 'verified', 'signed', 'cancelled', 'expired'])],
            'search' => ['nullable', 'string', 'max:120'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $query = AnnualReportRequest::query()
            ->where('workspace_id', $workspace->id)
            ->with('form:id,slug,title')
            ->orderByDesc('id');
        $status = $validated['status'] ?? null;
        if ($status === AnnualReportRequest::STATUS_EXPIRED) {
            $query->whereNotIn('status', [AnnualReportRequest::STATUS_SIGNED, AnnualReportRequest::STATUS_CANCELLED])
                ->where('expires_at', '<', now());
        } elseif ($status !== null) {
            $query->where('status', $status);
            if (! in_array($status, [AnnualReportRequest::STATUS_SIGNED, AnnualReportRequest::STATUS_CANCELLED], true)) {
                $query->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>=', now()));
            }
        }
        if (filled($validated['search'] ?? null)) {
            $term = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_strtolower(trim($validated['search']))) . '%';
            $query->where(fn ($q) => $q->whereRaw('LOWER(client_name) LIKE ?', [$term])
                ->orWhereRaw('LOWER(client_email) LIKE ?', [$term]));
        }

        $page = $query->paginate(20);

        return response()->json([
            'data' => collect($page->items())->map(fn (AnnualReportRequest $item) => $this->presenter->summary($item))->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'total' => $page->total(),
            ],
        ])->header('Cache-Control', 'no-store');
    }

    public function store(Request $request, Workspace $workspace, AnnualReportRequests $requests): JsonResponse
    {
        $user = $this->writer($request, $workspace);
        abort_unless($this->access->pipelineAvailable(), 503, trans('annual_report.errors.unavailable'));

        $maxKb = (int) ceil(DocumentPdfGateway::ANNUAL_REPORT_MAX_SOURCE_BYTES / 1024);
        $passcodeRule = ['nullable', 'string', 'min:' . (int) config('annual_report.passcode.min_length', 4), 'max:' . (int) config('annual_report.passcode.max_length', 64)];
        $validated = $request->validate([
            'client_name' => ['required', 'string', 'max:120'],
            'client_email' => ['required', 'email', 'max:254'],
            'client_phone' => ['nullable', 'string', 'max:30'],
            'tax_year' => ['nullable', 'integer', 'min:2000', 'max:' . ((int) now()->year + 1)],
            'source_pdf' => ['required', 'file', 'mimes:pdf', 'max:' . $maxKb],
            'signature_page' => ['required', 'integer', 'min:1', 'max:' . DocumentPdfGateway::ANNUAL_REPORT_MAX_PAGES],
            'signature_x' => ['required', 'numeric', 'min:0', 'max:1'],
            'signature_y' => ['required', 'numeric', 'min:0', 'max:1'],
            'signature_width' => ['required', 'numeric', 'gt:0', 'max:1'],
            'signature_height' => ['required', 'numeric', 'gt:0', 'max:1'],
            'identity_method' => ['required', Rule::in(AnnualReportRequest::METHODS)],
            'passcode' => [...$passcodeRule, Rule::requiredIf(fn () => in_array($request->input('identity_method'), [AnnualReportRequest::METHOD_PASSCODE, AnnualReportRequest::METHOD_BOTH], true))],
            'passcode_hint' => ['nullable', 'string', 'max:120', Rule::requiredIf(fn () => in_array($request->input('identity_method'), [AnnualReportRequest::METHOD_PASSCODE, AnnualReportRequest::METHOD_BOTH], true))],
            'delivery_channel' => ['required', Rule::in([AnnualReportRequest::CHANNEL_EMAIL, AnnualReportRequest::CHANNEL_SMS])],
            'sms_consent' => ['nullable', 'boolean'],
            'attestation_identification' => ['required', Rule::in(AnnualReportRequest::IDENTIFICATIONS)],
            'attestation_contact_ownership' => ['accepted'],
            'attestation_version' => ['required', 'string', 'max:80'],
        ]);
        if ((float) $validated['signature_x'] + (float) $validated['signature_width'] > 1.000001
            || (float) $validated['signature_y'] + (float) $validated['signature_height'] > 1.000001) {
            return response()->json([
                'message' => trans('annual_report.errors.signature_box'),
                'errors' => ['signature_x' => [trans('annual_report.errors.signature_box')]],
            ], 422);
        }
        if ($validated['delivery_channel'] === AnnualReportRequest::CHANNEL_SMS && ! $this->smsAvailable($workspace)) {
            return response()->json([
                'message' => trans('annual_report.errors.sms_unavailable'),
                'errors' => ['delivery_channel' => [trans('annual_report.errors.sms_unavailable')]],
            ], 422);
        }

        $created = $requests->create($user, $workspace, $validated, $request->file('source_pdf'), $request);

        return response()->json(['request' => $this->presenter->detail($created['request'])], 201)
            ->header('Cache-Control', 'no-store');
    }

    public function show(Request $request, Workspace $workspace, string $annualReport): JsonResponse
    {
        $this->enabled($request, $workspace);

        return response()->json(['request' => $this->presenter->detail($this->find($workspace, $annualReport))])
            ->header('Cache-Control', 'no-store');
    }

    public function resend(Request $request, Workspace $workspace, string $annualReport, AnnualReportRequests $requests): JsonResponse
    {
        $user = $this->writer($request, $workspace);
        $resent = $requests->resend($user, $this->find($workspace, $annualReport), $request);

        return response()->json(['request' => $this->presenter->detail($resent['request'])])
            ->header('Cache-Control', 'no-store');
    }

    public function cancel(Request $request, Workspace $workspace, string $annualReport, AnnualReportRequests $requests): JsonResponse
    {
        $user = $this->writer($request, $workspace);
        $cancelled = $requests->cancel($user, $this->find($workspace, $annualReport), $request);

        return response()->json(['request' => $this->presenter->detail($cancelled)])
            ->header('Cache-Control', 'no-store');
    }

    public function signedPdf(Request $request, Workspace $workspace, string $annualReport, AnnualReportSigning $signing)
    {
        $user = $this->enabled($request, $workspace);
        $item = $this->find($workspace, $annualReport);
        if (! $item->isSigned()) {
            throw new AnnualReportConflictException('not_signed', trans('annual_report.errors.not_signed'));
        }
        $bytes = $signing->signedPdf($item, AnnualReportEvent::ACTOR_REPRESENTATIVE, [
            ...AnnualReportEventLog::context($request),
            'user_id' => $user->id,
        ]);

        return response($bytes, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => ContentDispositionBuilder::attachment(AnnualReportSigning::signedFileName($item)),
            'Cache-Control' => 'private, max-age=0, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    private function member(Request $request, Workspace $workspace): User
    {
        $user = $request->user();
        abort_unless($user instanceof User, 401);
        abort_unless($user->ownsWorkspace($workspace), 403);

        return $user;
    }

    /** Closed gate: as though there were nothing here. */
    private function enabled(Request $request, Workspace $workspace): User
    {
        $user = $this->member($request, $workspace);
        abort_unless($this->access->enabledIn($user, $workspace), 404);

        return $user;
    }

    private function writer(Request $request, Workspace $workspace): User
    {
        $user = $this->enabled($request, $workspace);
        abort_unless($this->access->canWrite($user, $workspace), 403);

        return $user;
    }

    private function find(Workspace $workspace, string $id): AnnualReportRequest
    {
        abort_unless(preg_match('/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/i', $id) === 1, 404);

        return app(AnnualReportSigning::class)->reconcile(AnnualReportRequest::query()
            ->where('workspace_id', $workspace->id)
            ->where('uuid', strtolower($id))
            ->firstOrFail());
    }

    private function smsAvailable(Workspace $workspace): bool
    {
        try {
            return ProductAvailability::forWorkspace($workspace)['sms'] === true
                && $workspace->hasFeature('phone_delivery');
        } catch (EntitlementException $exception) {
            $exception->logFailedClosed('annual_report_sms', 'phone_delivery', $workspace->id);

            return false;
        }
    }
}
