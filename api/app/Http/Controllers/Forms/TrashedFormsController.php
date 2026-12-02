<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\TrashedFormListResource;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Auth\CurrentActor;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignedAllowance;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use App\Exceptions\FormRevisionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Response;

/**
 * Phase 5d — trashed (soft-deleted) forms surface for the Hebrew dashboard.
 *
 * Scoped to the current actor's workspace (not admin-global). Mirrors the
 * creator-ownership semantics enforced by `FormPolicy@restore|forceDelete`
 * via `canPerformWriteOperation` so users only ever see and act on forms
 * they own.
 *
 * Route surface:
 *   GET    /open/workspaces/{workspace}/forms/trashed  — list
 *   POST   /open/forms/{slug}/restore                   — soft-restore
 *   DELETE /open/forms/{slug}/force                     — permanent delete
 *
 * The list endpoint takes a workspace URL parameter (rather than reading
 * from `CurrentActor->workspace()`) for parity with the upstream forms list
 * route and to keep the URL shape shareable/cacheable.
 */
class TrashedFormsController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index(\App\Models\Workspace $workspace, Request $request): JsonResponse
    {
        $this->authorize('view', $workspace);
        $this->authorize('viewAny', Form::class);

        $actor = $this->currentUser();
        abort_if($actor === null, 503, trans('messages.workspace.local_actor_unresolved'));

        $query = $workspace->forms()
            ->onlyTrashed()
            ->where('creator_id', $actor->id)
            ->with('workspace');

        // Free-text search across title + tags. Tags are stored as JSON, so the
        // column is cast to text before matching: on PostgreSQL `tags` is
        // `jsonb`, and `jsonb LIKE text` is an undefined operator that 500s the
        // request rather than simply matching nothing.
        // See Form::tagsTextExpression().
        //
        // The operator has to fold case too, since this is a term the user
        // typed and PostgreSQL's `LIKE` is case-sensitive.
        // See Form::caseInsensitiveLikeOperator().
        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            // `|` as the escape character, declared with an explicit ESCAPE
            // clause, matching the dashboard search. A backslash cannot be used
            // implicitly: PostgreSQL treats it as the default LIKE escape, but
            // SQLite has none, so `\%` means "a literal %" on one driver and
            // "a backslash then any run of characters" on the other.
            $like = '%' . str_replace(['|', '%', '_'], ['||', '|%', '|_'], $search) . '%';
            $tagsAsText = Form::tagsTextExpression($query->getConnection()->getDriverName());
            $operator = Form::caseInsensitiveLikeOperator($query->getConnection()->getDriverName());
            $query->where(function ($q) use ($like, $tagsAsText, $operator) {
                $q->whereRaw("title $operator ? ESCAPE '|'", [$like])
                    ->orWhereRaw($tagsAsText . " $operator ? ESCAPE '|'", [$like]);
            });
        }

        $this->applySort($query, (string) $request->query('sort', 'recent'));

        if ($request->boolean('selection')) {
            $forms = $query->limit(FormRevision::MAX_SELECTION + 1)->get(['id', 'definition_revision']);
            abort_if($forms->count() > FormRevision::MAX_SELECTION, 422, trans('messages.form.bulk_revision_scope_too_large'));

            return Response::json([
                'total' => $forms->count(),
                'expected_revisions' => (object) $forms->pluck('definition_revision', 'id')->all(),
            ]);
        }

        $forms = $query->paginate(25)->withQueryString();

        return TrashedFormListResource::collection($forms)->response();
    }

    /**
     * Apply a whitelisted sort to the trashed-forms query. Defaults to most
     * recently deleted first so the surface always has a deterministic order.
     *
     * Each sort ends on the id, in its own direction. A bulk trash stamps up to
     * a hundred forms with one `deleted_at` second, and titles repeat; Postgres
     * returns tied rows in a different order per page query, so without a
     * unique last key the infinite list showed some forms twice and never
     * showed others — which then could not be restored from here.
     */
    private function applySort($query, string $sort): void
    {
        switch ($sort) {
            case 'oldest':
                $query->orderBy('deleted_at')->orderBy('id');
                break;
            case 'name':
                $query->orderBy('title')->orderBy('id');
                break;
            case 'recent':
            default:
                $query->orderByDesc('deleted_at')->orderByDesc('id');
                break;
        }
    }

    public function restore(Request $request, string $slug): JsonResponse
    {
        $form = Form::onlyTrashed()->whereSlug($slug)->firstOrFail();
        $this->authorize('restore', $form);

        $currentUser = $this->currentUser();
        abort_if($currentUser === null, 401, trans('messages.workspace.unauthenticated'));

        [$planWarning, $verificationWarning] = $this->restoreFormWithCoercion($form, $currentUser, FormRevision::fromRequest($request, $form));

        $response = (new TrashedFormListResource($form->loadMissing('workspace')))->response();
        if ($planWarning !== null) {
            $data = $response->getData(true);
            $data['plan_limit_warning'] = $planWarning;
            $response->setData($data);
        }
        if ($verificationWarning !== null) {
            $data = $response->getData(true);
            $data['email_verification_warning'] = $verificationWarning;
            $response->setData($data);
        }
        if (SignedAllowance::opensSignatureForm(null, $form)
            && ($allowance = SignedAllowance::forWorkspace($form->workspace)) !== null) {
            $data = $response->getData(true);
            $data['signed_allowance'] = $allowance;
            $response->setData($data);
        }
        return $response->header('ETag', $form->definitionEtag());
    }

    /**
     * Restore a single trashed form inside a transaction, applying the
     * plan-tier active-form quota soft-coercion and email-verification gate.
     *
     * If the trashed form was public and restoring would push the workspace
     * past the active-form cap (or the user can't publish yet), it is restored
     * as `draft` and the relevant warning payload is returned so callers can
     * surface the upgrade / verification UX.
     *
     * @return array{0: ?array, 1: ?array} `[planWarning, verificationWarning]`
     */
    private function restoreFormWithCoercion(Form $form, User $currentUser, int $expected): array
    {
        $planWarning = null;
        $verificationWarning = null;

        app(FormDefinitionOperations::class)->locked($currentUser, $form, $expected, function (Form $form) use ($currentUser, &$planWarning, &$verificationWarning) {
            $limit = PlanPolicy::workspaceLimit($form->workspace, 'forms');
            if ($form->visibility === 'public' && !EmailVerificationGate::canPublishForms($currentUser)) {
                $form->visibility = 'draft';
                $form->published_at = null;
                $verificationWarning = EmailVerificationGate::buildPublishWarning([
                    'outcome' => 'restored_as_draft',
                    'surface' => 'forms.restore',
                    'form_id' => $form->id,
                ]);
            } elseif ($form->visibility === 'public' && $limit !== null && !PlanPolicy::canActivateForm($form->workspace, $form->id)) {
                $form->visibility = 'draft';
                $form->published_at = null;
                $planWarning = PlanPolicy::buildLimitWarning(
                    limitCode: 'active_forms_soft',
                    feature: 'forms',
                    limit: (int) $limit,
                    current: PlanPolicy::activeFormCount($form->workspace, $form->id),
                );
            }
            $form->restore();
        }, 'restore');

        return [$planWarning, $verificationWarning];
    }

    public function forceDelete(Request $request, string $slug)
    {
        $form = Form::onlyTrashed()->whereSlug($slug)->firstOrFail();
        $this->authorize('forceDelete', $form);

        app(FormDefinitionOperations::class)->locked(
            $this->currentUser(), $form, FormRevision::fromRequest($request, $form),
            fn (Form $locked) => $locked->forceDelete(), 'forceDelete',
        );

        return Response::noContent();
    }

    /**
     * Bulk-restore trashed forms scoped to the current creator + workspace.
     *
     * Accepts either an explicit list of slugs or the `"all"` sentinel to
     * restore the entire trash. Each form is authorized + coerced individually
     * (reusing the single-restore quota/verification semantics); forms the
     * actor cannot restore are silently skipped rather than failing the batch.
     * Returns a summary plus the first plan-limit and email-verification
     * warnings encountered, so a form restored as a draft always says why.
     */
    public function bulkRestore(\App\Models\Workspace $workspace, Request $request): JsonResponse
    {
        $this->authorize('view', $workspace);
        $this->authorize('viewAny', Form::class);

        $currentUser = $this->currentUser();
        abort_if($currentUser === null, 401, trans('messages.workspace.unauthenticated'));

        $forms = $this->resolveBulkForms($workspace, $currentUser, $request);
        $expected = FormRevision::forSelection($request, $forms);

        $restored = 0;
        $skipped = $this->requestedCount($request) - $forms->count();
        $planWarning = null;
        $verificationWarning = null;
        $failures = [];
        // Restored forms that are live again and collect signatures, so the
        // response can say once what the account's balance means for them.
        $signatureFormIds = [];
        foreach ($forms as $form) {
            if (!$currentUser->can('restore', $form)) {
                $skipped++;
                continue;
            }
            try {
                [$warning, $verification] = $this->restoreFormWithCoercion($form, $currentUser, $expected[$form->id]);
            } catch (FormRevisionException $exception) {
                $skipped++;
                $failures[] = ['id' => $form->id, 'code' => $exception->errorCode];
                continue;
            }
            if ($warning !== null && $planWarning === null) {
                $planWarning = $warning;
            }
            if ($verification !== null && $verificationWarning === null) {
                $verificationWarning = $verification;
            }
            if (SignedAllowance::opensSignatureForm(null, $form)) {
                $signatureFormIds[] = $form->id;
            }
            $restored++;
        }

        $payload = ['restored' => $restored, 'skipped' => $skipped, 'failures' => $failures];
        if ($planWarning !== null) {
            $payload['plan_limit_warning'] = $planWarning;
        }
        if ($verificationWarning !== null) {
            $payload['email_verification_warning'] = $verificationWarning;
        }
        if ($signatureFormIds !== [] && ($allowance = SignedAllowance::forWorkspace($workspace)) !== null) {
            $payload['signature_form_ids'] = $signatureFormIds;
            $payload['signed_allowance'] = $allowance;
        }

        return Response::json($payload);
    }

    /**
     * Bulk permanent-delete trashed forms scoped to the current creator +
     * workspace. Accepts a slug list or the `"all"` sentinel (empty trash).
     * Forms the actor cannot force-delete are skipped.
     */
    public function bulkForceDelete(\App\Models\Workspace $workspace, Request $request): JsonResponse
    {
        $this->authorize('view', $workspace);
        $this->authorize('viewAny', Form::class);

        $currentUser = $this->currentUser();
        abort_if($currentUser === null, 401, trans('messages.workspace.unauthenticated'));

        $forms = $this->resolveBulkForms($workspace, $currentUser, $request);
        $expected = FormRevision::forSelection($request, $forms);

        $deleted = 0;
        $skipped = $this->requestedCount($request) - $forms->count();
        $failures = [];
        foreach ($forms as $form) {
            if (!$currentUser->can('forceDelete', $form)) {
                $skipped++;
                continue;
            }
            try {
                app(FormDefinitionOperations::class)->locked(
                    $currentUser, $form, $expected[$form->id],
                    fn (Form $locked) => $locked->forceDelete(), 'forceDelete',
                );
                $deleted++;
            } catch (FormRevisionException $exception) {
                $skipped++;
                $failures[] = ['id' => $form->id, 'code' => $exception->errorCode];
            }
        }

        return Response::json(['deleted' => $deleted, 'skipped' => $skipped, 'failures' => $failures]);
    }

    /**
     * Resolve the set of trashed forms a bulk operation should act on.
     *
     * Always scoped to `onlyTrashed()` + the actor's `creator_id` within the
     * given workspace so a forged slug from another workspace/owner can never
     * be touched. `slugs: "all"` selects the whole trash; otherwise only the
     * provided slugs (deduped, capped) are matched.
     *
     * @return \Illuminate\Support\Collection<int, Form>
     */
    private function resolveBulkForms(\App\Models\Workspace $workspace, User $currentUser, Request $request)
    {
        $validated = $request->validate([
            'slugs' => ['required'],
            'slugs.*' => ['string'],
        ]);

        $base = $workspace->forms()
            ->onlyTrashed()
            ->where('creator_id', $currentUser->id)
            ->with('workspace');

        if ($validated['slugs'] === 'all') {
            $expected = FormRevision::selection($request);

            // "All" means the reviewed selection, never forms added to trash later.
            $forms = $base->whereIn('id', array_keys($expected))->get();
            return $forms;
        }

        abort_if(!is_array($validated['slugs']), 422, trans('messages.workspace.unauthenticated'));

        $slugs = collect($validated['slugs'])
            ->filter(fn ($s) => is_string($s) && $s !== '')
            ->unique()
            ->values()
            ->all();
        abort_if(count($slugs) > FormRevision::MAX_SELECTION, 422, trans('messages.form.bulk_revision_scope_too_large'));

        if ($slugs === []) {
            return collect();
        }

        $forms = $base->whereIn('slug', $slugs)->get();
        return $forms;
    }

    private function requestedCount(Request $request): int
    {
        return $request->input('slugs') === 'all'
            ? count(FormRevision::selection($request))
            : count(array_unique($request->input('slugs')));
    }

    private function currentUser(): ?\App\Models\User
    {
        $actor = app(CurrentActor::class)->user();
        if ($actor instanceof \App\Models\User) {
            return $actor;
        }

        $authUser = \Illuminate\Support\Facades\Auth::user();
        return $authUser instanceof \App\Models\User ? $authUser : null;
    }
}
