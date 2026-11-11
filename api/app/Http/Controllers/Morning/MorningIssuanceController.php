<?php

namespace App\Http\Controllers\Morning;

use App\Http\Controllers\Controller;
use App\Http\Resources\Morning\MorningDocumentIssuanceResource;
use App\Jobs\Morning\IssueMorningDocumentJob;
use App\Models\Forms\Form;
use App\Models\Morning\MorningDocumentIssuance;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningReconciler;
use App\Service\Morning\MorningReprocessor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The audit trail for Morning issuances, and the only actions allowed on it.
 *
 * The action surface is intentionally state-specific rather than a generic
 * "retry". A row Formy knows produced nothing may be retried; a row whose
 * outcome is unknown may only be *looked up*. Exposing one button that does
 * both is how a customer ends up with two tax invoices for one sale, so the
 * distinction is enforced here rather than left to the UI.
 */
class MorningIssuanceController extends Controller
{
    public function __construct(
        private readonly MorningReconciler $reconciler,
        private readonly MorningReprocessor $reprocessor,
    ) {
        $this->middleware('auth');
    }

    public function index(Request $request, Form $form): JsonResponse
    {
        $this->guardStored($form);

        $filters = $request->validate([
            'state' => ['nullable', Rule::in(self::states())],
            'submission_id' => ['nullable', 'integer'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = $form->morningIssuances()
            ->with('formIntegration')
            ->orderByDesc('morning_document_issuances.id');

        if (!empty($filters['state'])) {
            $query->where('state', $filters['state']);
        }

        if (!empty($filters['submission_id'])) {
            $query->where('form_submission_id', $filters['submission_id']);
        }

        return response()->json([
            'data' => MorningDocumentIssuanceResource::collection(
                $query->paginate($filters['per_page'] ?? 25)
            ),
            'counts' => $form->morningIssuances()
                ->selectRaw('state, count(*) as total')
                ->groupBy('state')
                ->pluck('total', 'state'),
        ]);
    }

    /**
     * Ask Morning whether the document exists. Never creates one.
     */
    public function reconcile(Form $form, MorningDocumentIssuance $issuance): JsonResponse
    {
        $this->guardStored($form, $issuance);

        $result = $this->reconciler->reconcile($issuance);

        return response()->json([
            'result' => $result->toArray(),
            'issuance' => new MorningDocumentIssuanceResource($issuance->fresh()),
        ], $result->outcome->isResolved() ? 200 : 202);
    }

    /**
     * Attach a document an admin found themselves, after verifying it.
     */
    public function link(Request $request, Form $form, MorningDocumentIssuance $issuance): JsonResponse
    {
        $this->guardStored($form, $issuance);

        $data = $request->validate([
            'document_id' => ['required', 'string', 'max:120'],
        ]);

        $result = $this->reconciler->link($issuance, $data['document_id'], $request->user());

        return response()->json([
            'result' => $result->toArray(),
            'issuance' => new MorningDocumentIssuanceResource($issuance->fresh()),
        ], $result->outcome->isResolved() ? 200 : 422);
    }

    /**
     * Try again — only for rows where Formy knows nothing was created.
     */
    public function retry(Form $form, MorningDocumentIssuance $issuance): JsonResponse
    {
        $this->guard($form, $issuance);

        if (!$issuance->isRetryable()) {
            return response()->json([
                'message' => trans('messages.morning.retry_not_allowed'),
            ], 422);
        }

        if (!$issuance->requeue()) {
            return response()->json([
                'message' => trans('messages.morning.retry_not_allowed'),
            ], 422);
        }

        IssueMorningDocumentJob::dispatch($issuance->id);

        return response()->json([
            'issuance' => new MorningDocumentIssuanceResource($issuance->fresh()),
        ]);
    }

    /**
     * What plan-paused work is waiting, so an admin can decide with numbers in
     * front of them instead of a vague "some submissions were skipped".
     */
    public function pausedSummary(Form $form): JsonResponse
    {
        $this->guardStored($form);

        return response()->json($this->reprocessor->summary($form));
    }

    /**
     * Issue documents for previously paused submissions.
     *
     * Explicit ids only. There is deliberately no "reprocess everything"
     * shortcut and nothing runs on upgrade: each row in this list becomes a
     * real tax document, so the customer authorises them by name.
     */
    public function reprocess(Request $request, Form $form): JsonResponse
    {
        $this->guard($form);

        $data = $request->validate([
            'issuance_ids' => ['required', 'array', 'min:1', 'max:' . config('morning.reprocess.batch_limit', 50)],
            'issuance_ids.*' => ['integer'],
            'confirm' => ['accepted'],
        ]);

        return response()->json(
            $this->reprocessor->reprocess($form, $data['issuance_ids'], $request->user())
        );
    }

    /**
     * Availability, then form ownership, then workspace admin, then — for a
     * nested row — that the row actually belongs to this form. The last check
     * is what stops a valid id from another workspace being replayed here.
     *
     * Only for actions that can create a new document: retry and reprocess.
     */
    private function guard(Form $form, ?MorningDocumentIssuance $issuance = null): void
    {
        MorningAvailability::assertAvailable($form->workspace);
        $this->guardStored($form, $issuance);
    }

    /**
     * The same ownership checks without the availability gate.
     *
     * For reading the ledger and for resolving a row that already exists.
     * `assertAvailable` fails when the deployment switch is off, when the
     * workspace falls outside the pilot allowlist, and when the plan feature
     * lapses — none of which should hide a record of documents that were
     * already issued. `MorningIssuanceController::index` is the only read path
     * for `morning_document_issuances` in the whole application, so gating it
     * meant a customer who cancelled lost on-screen access to which document
     * was issued for which submission, under which credential version, with
     * which reference. Those rows are the only local evidence that an
     * unrevokable document exists; the branch treats destroying them as an
     * error-level event, so entitlement must not decide who can read them.
     *
     * Reconcile and link are here for a sharper reason: they are the only way
     * out of `uncertain`, the state that means a tax document may or may not
     * exist. A plan lapsing while one is outstanding would freeze it there
     * permanently. Reconcile does reach Morning, but only to search for a
     * reference it already wrote — it creates nothing.
     *
     * This is what the runbook has always described: the kill switch stops
     * "submission, retry, or reprocess", leaves issuance history readable, and
     * keeps reconciliation of already-uncertain rows working.
     */
    private function guardStored(Form $form, ?MorningDocumentIssuance $issuance = null): void
    {
        $this->authorize('manageIntegrations', $form);

        abort_unless(
            $form->workspace && $form->workspace->isAdminUser(auth()->user()),
            403,
            trans('messages.morning.admin_only'),
        );

        if ($issuance) {
            abort_unless(
                $issuance->formIntegration?->form_id === $form->id,
                404,
                trans('messages.morning.issuance_not_found'),
            );
        }
    }

    /**
     * @return array<int, string>
     */
    public static function states(): array
    {
        return [
            MorningDocumentIssuance::STATE_PENDING,
            MorningDocumentIssuance::STATE_PROCESSING,
            MorningDocumentIssuance::STATE_SUCCEEDED,
            MorningDocumentIssuance::STATE_FAILED_SAFE,
            MorningDocumentIssuance::STATE_UNCERTAIN,
            MorningDocumentIssuance::STATE_REVIEW_REQUIRED,
            MorningDocumentIssuance::STATE_SKIPPED_LOGIC,
            MorningDocumentIssuance::STATE_SKIPPED_PLAN,
        ];
    }
}
