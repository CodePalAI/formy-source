<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormListResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Auth\CurrentActor;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignedAllowance;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

/**
 * Formy MVP dashboard controller.
 *
 * A thin wrapper around the upstream Form persistence layer that:
 *  - resolves the workspace from `CurrentActor` (no workspace id in URLs);
 *  - exposes a paginated list with stable per-tab counts and a search filter;
 *  - exposes two narrow mutation endpoints used by the dashboard table
 *    (publish toggle + rename) so we don't have to lean on the heavy upstream
 *    FormController@update for one-field changes.
 *
 * Kept separate from `FormController` so the upstream patch surface stays
 * minimal.
 */
class MvpDashboardFormController extends Controller
{
    public const VISIBILITY_TABS = ['all', 'public', 'draft'];

    /**
     * Sort modes accepted by the dashboard list. `recent` (last updated) is
     * the default and mirrors the legacy hardcoded ordering.
     */
    public const SORT_OPTIONS = ['recent', 'created', 'submissions'];

    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index(Request $request): JsonResponse
    {
        $workspace = $this->workspaceOrFail();
        $this->authorize('ownsWorkspace', $workspace);
        $this->authorize('viewAny', Form::class);

        $status = $this->resolveStatus($request);
        $sort = $this->resolveSort($request);
        $search = trim((string) $request->query('search', ''));

        $base = $workspace->forms()
            ->select([
                'id',
                'definition_revision',
                'slug',
                'title',
                'visibility',
                'tags',
                'closes_at',
                'published_at',
                'max_submissions_count',
                'workspace_id',
                'custom_domain',
                'properties',
                'created_at',
                'updated_at',
            ])
            ->with(['workspace']);

        $query = (clone $base)
            ->withCount(['submissions as submissions_count' => fn ($q) => $q->where('status', FormSubmission::STATUS_COMPLETED)])
            ->withTotalViews()
            ->withCollectsSignatures();

        $this->applySort($query, $sort);

        if ($search !== '') {
            // Case-insensitive on every driver: PostgreSQL's LIKE is not.
            // See Form::caseInsensitiveLikeOperator().
            $like = Form::caseInsensitiveLikeOperator($query->getConnection()->getDriverName());
            $query->whereRaw("title $like ? ESCAPE '|'", ['%' . $this->escapeLike($search) . '%']);
        }

        if ($status !== 'all') {
            $query->where('visibility', $status);
        }

        $forms = $query->paginate(10)->withQueryString();

        // Tab counts are workspace-scoped and intentionally NOT filtered by
        // search, so the user always sees the underlying totals while typing.
        $countsBase = $workspace->forms()->select('id', 'visibility');
        $counts = [
            'all' => (clone $countsBase)->count(),
            'public' => (clone $countsBase)->where('visibility', 'public')->count(),
            'draft' => (clone $countsBase)->where('visibility', 'draft')->count(),
        ];

        // Workspace-wide aggregate stats power the dashboard summary strip.
        // Computed across ALL workspace forms (not just the current page) so
        // the totals stay correct under pagination. Only lightweight columns
        // (id + the two computed counts) are hydrated.
        $statsRows = $workspace->forms()
            ->select('id')
            ->withCount(['submissions as submissions_count' => fn ($q) => $q->where('status', FormSubmission::STATUS_COMPLETED)])
            ->withTotalViews()
            ->get();
        $stats = [
            'forms' => $counts['all'],
            'submissions' => (int) $statsRows->sum('submissions_count'),
            'views' => (int) $statsRows->sum('total_views_count'),
        ];

        return FormListResource::collection($forms)
            ->additional(['counts' => $counts, 'stats' => $stats])
            ->response();
    }

    public function rename(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);

        $data = $request->validate([
            'title' => ['required', 'string', 'min:1', 'max:120'],
        ]);

        app(\App\Service\Forms\FormDefinitionOperations::class)->locked(
            $this->currentUser(), $form, \App\Service\Forms\FormRevision::fromRequest($request, $form),
            fn (Form $locked) => $locked->update(['title' => $data['title']]),
        );

        return (new FormListResource($form->loadMissing('workspace')))->response();
    }

    public function setVisibility(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);

        $currentUser = $this->currentUser();
        abort_if($currentUser === null, 401, trans('messages.workspace.unauthenticated'));

        $data = $request->validate([
            'visibility' => ['required', Rule::in(['public', 'draft'])],
        ]);

        $newVisibility = $data['visibility'];
        $expectedRevision = \App\Service\Forms\FormRevision::fromRequest($request, $form);
        if ($newVisibility === 'draft') {
            app(\App\Service\Forms\FormLifecycleOperations::class)->unpublish($currentUser, $form, $expectedRevision);

            return (new FormListResource($form->loadMissing('workspace')))->response();
        }

        // Plan-tier active-form quota — only enforced when we're flipping
        // from a non-public state to `public`. We take a row-lock on the
        // workspace's forms first so two simultaneous publish requests can't
        // both pass the count check and produce N+1 active forms.
        $signatureFormOpened = false;
        app(\App\Service\Forms\FormDefinitionOperations::class)->locked(
            $currentUser, $form, $expectedRevision,
            function (Form $form) use ($newVisibility, $currentUser, &$signatureFormOpened) {

            $before = clone $form;
            if ($newVisibility === 'public' && $form->visibility !== 'public') {
                EmailVerificationGate::assertCanPublishForms($currentUser, [
                    'surface' => 'dashboard.forms.visibility',
                    'form_id' => $form->id,
                ]);
                PlanPolicy::assertCanActivateForm($form->workspace, $form->id);
                // A draft may hold more questions than the plan publishes.
                PlanPolicy::assertFieldCount($form->workspace, $form->properties ?? [], ['action' => 'publish']);
            }

            // Preserve `published_at` once set so the dashboard column reflects the
            // first time the form went live, not the most recent toggle.
            if ($newVisibility === 'public' && $form->published_at === null) {
                $form->published_at = now();
            }

            $form->visibility = $newVisibility;
            $form->save();
            $signatureFormOpened = SignedAllowance::opensSignatureForm($before, $form);
        });

        $response = (new FormListResource($form->loadMissing('workspace')))->response();
        // Never a refusal: the form is live either way. The balance is stated
        // so the person publishing hears what happens when it runs out. Merged
        // at the top level rather than through `additional()`, which would
        // wrap the form itself in `data` and break every reader of this row.
        if ($signatureFormOpened && ($allowance = SignedAllowance::forWorkspace($form->workspace)) !== null) {
            $response->setData([...$response->getData(true), 'signed_allowance' => $allowance]);
        }

        return $response;
    }

    private function workspaceOrFail()
    {
        $workspace = app(CurrentActor::class)->workspace();
        abort_if($workspace === null, 503, trans('messages.workspace.local_actor_unresolved'));
        return $workspace;
    }

    private function resolveStatus(Request $request): string
    {
        $status = (string) $request->query('status', 'all');
        return in_array($status, self::VISIBILITY_TABS, true) ? $status : 'all';
    }

    private function resolveSort(Request $request): string
    {
        $sort = (string) $request->query('sort', 'recent');
        return in_array($sort, self::SORT_OPTIONS, true) ? $sort : 'recent';
    }

    /**
     * Apply a whitelisted sort to the dashboard list query. Every branch ends
     * on the id, the one unique key, so ordering is deterministic across
     * pages: a bulk action stamps many forms with one `updated_at` second, and
     * Postgres orders tied rows differently per page query.
     */
    private function applySort($query, string $sort): void
    {
        match ($sort) {
            'created' => $query->orderByDesc('created_at')->orderByDesc('id'),
            'submissions' => $query->orderByDesc('submissions_count')->orderByDesc('updated_at')->orderByDesc('id'),
            default => $query->orderByDesc('updated_at')->orderByDesc('id'),
        };
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['|', '%', '_'], ['||', '|%', '|_'], $value);
    }

    private function currentUser(): ?User
    {
        $actorUser = app(CurrentActor::class)->user();
        if ($actorUser instanceof User) {
            return $actorUser;
        }

        $authUser = Auth::user();
        return $authUser instanceof User ? $authUser : null;
    }
}
