<?php

namespace App\Http\Controllers;

use App\Http\Requests\Workspace\BrandSettingsRequest;
use App\Http\Requests\Workspace\CustomDomainRequest;
use App\Http\Requests\Workspace\CustomCodeSettingsRequest;
use App\Http\Requests\Workspace\EmailSettingsRequest;
use App\Http\Requests\Workspace\ExternalFileLinkSettingsRequest;
use App\Http\Resources\WorkspaceResource;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\CurrentActor;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Plans\PlanPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

class WorkspaceController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index()
    {
        $this->authorize('viewAny', Workspace::class);

        // Eager load users with pivot roles to prevent N+1 queries in WorkspaceResource
        // Make this query identical to UserController to avoid duplicate database work
        $user = $this->currentUser();
        if (!$user instanceof User) {
            // Mirror UserController::current()'s deterministic 503 in local-actor mode so a
            // mis-seeded local environment fails fast instead of dereferencing null below.
            if (config('formy.actor_provider') === 'local') {
                return response()->json([
                    'message' => trans('messages.workspace.local_actor_unresolved'),
                    'hint' => trans('messages.workspace.local_actor_hint'),
                ], 503);
            }

            return response()->json(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $workspaces = $user->workspaces()
            ->withPivot('role')
            ->with([
                'users' => function ($subQuery) {
                    $subQuery->withPivot('role');
                }
            ])
            ->get();

        return WorkspaceResource::collection($workspaces);
    }

    public function saveCustomDomain(CustomDomainRequest $request)
    {
        $this->authorize('adminAction', $request->workspace);
        PlanPolicy::assertCanUseCustomDomain($request->workspace, count($request->customDomains));

        $request->workspace->custom_domains = $request->customDomains;
        $request->workspace->save();

        return new WorkspaceResource($request->workspace);
    }

    public function saveEmailSettings(EmailSettingsRequest $request)
    {
        $this->authorize('adminAction', $request->workspace);
        PlanPolicy::assertCanUseCustomSmtp($request->workspace);

        $settings = $request->validated();

        // A sender address is only usable when a complete SMTP transport sits
        // behind it. Persisting one on its own produces mail we cannot send:
        // the message leaves through the platform's provider claiming a From
        // it is not authorised for, and gets rejected outright. Validation
        // already blocks that shape on this endpoint - this keeps the stored
        // settings consistent for anything written by another path.
        $hasCompleteSmtp = collect(['host', 'port', 'username', 'password'])
            ->every(fn ($key) => filled($settings[$key] ?? null));

        if (! $hasCompleteSmtp) {
            unset($settings['sender_address']);
        }

        $request->workspace->update(['settings' => array_merge($request->workspace->settings, ['email_settings' => $settings])]);

        return new WorkspaceResource($request->workspace);
    }

    public function saveCustomCodeSettings(CustomCodeSettingsRequest $request)
    {
        $this->authorize('adminAction', $request->workspace);
        PlanPolicy::assertCanUseCustomCode($request->workspace);

        $validated = $request->validated();
        $request->workspace->update([
            'settings' => array_merge($request->workspace->settings ?? [], [
                'custom_code' => $validated['custom_code'] ?? null,
                'custom_css' => $validated['custom_css'] ?? null,
            ]),
        ]);

        return new WorkspaceResource($request->workspace);
    }

    /**
     * The workspace brand every form inherits unless it chose its own (see
     * FormBrand). Admins only, and a plan with `remove_branding` to set one;
     * clearing it is always allowed, so a downgraded workspace can tidy up.
     */
    public function saveBrandSettings(BrandSettingsRequest $request)
    {
        $this->authorize('adminAction', $request->workspace);

        $brand = $request->brand();
        if ($brand !== null) {
            PlanPolicy::assertCanUseWorkspaceBrand($request->workspace);
        }

        $settings = $request->workspace->settings ?? [];
        if ($brand === null) {
            unset($settings['brand']);
        } else {
            $settings['brand'] = $brand;
        }
        $request->workspace->update(['settings' => $settings]);

        return new WorkspaceResource($request->workspace);
    }

    public function saveExternalFileLinkSettings(ExternalFileLinkSettingsRequest $request)
    {
        $this->authorize('adminAction', $request->workspace);

        $settings = $request->workspace->settings ?? [];
        $settings['external_file_links'] = [
            'expires_in_hours' => $request->validated('expires_in_hours'),
        ];

        $request->workspace->update(['settings' => $settings]);

        return new WorkspaceResource($request->workspace);
    }

    public function delete(Workspace $workspace)
    {
        $this->authorize('delete', $workspace);

        $id = $workspace->id;
        // Workspace::performDeleteOnModel revokes the evidence inside the
        // deletion transaction, after the entitlement locks are taken.
        $workspace->delete();

        return $this->success([
            'message' => trans('messages.workspace.deleted'),
            'workspace_id' => $id,
        ]);
    }

    public function create(Request $request)
    {
        $user = $this->currentUser() ?? $request->user();
        if (!$user instanceof User) {
            abort(401, trans('messages.workspace.unauthenticated'));
        }

        // Plan-tier workspace cap. Asserted explicitly *before* the policy
        // gate so the FE receives the structured plan_limit payload (and
        // opens the upgrade modal) instead of an opaque 403 from the
        // Gate's deny path.
        PlanPolicy::assertCanCreateWorkspace($user);

        $this->authorize('create', Workspace::class);

        $this->validate($request, [
            'name' => 'required',
        ]);

        $workspace = app(\App\Service\Plans\NativeEntitlementChanges::class)->run([$user->id], [], function () use ($user, $request): Workspace {
            $user = app(UserAuthorizationLock::class)->acquire($user->id);
            PlanPolicy::assertCanCreateWorkspace($user);
            $this->authorize('create', Workspace::class);
            $workspace = Workspace::create([
                'name' => $request->name,
                'icon' => ($request->emoji) ? $request->emoji : '',
            ]);
            $user->workspaces()->attach($workspace->id, ['role' => User::ROLE_ADMIN]);

            return $workspace;
        });

        // An organisation's admin creates workspaces for the organisation:
        // the new workspace joins its enterprise contract.
        app(\App\Service\Enterprise\EnterpriseLinks::class)->autoLink($workspace, $user);

        return $this->success([
            'message' => trans('messages.workspace.created'),
            'workspace_id' => $workspace->id,
            'workspace' => new WorkspaceResource($workspace),
        ]);
    }

    public function update(Request $request, Workspace $workspace)
    {
        $this->authorize('update', $workspace);

        $this->validate($request, [
            'name' => 'required',
        ]);

        $workspace->update([
            'name' => $request->name,
            'icon' => $request->emoji ?? '',
        ]);

        return $this->success([
            'message' => trans('messages.workspace.updated'),
            'workspace' => new WorkspaceResource($workspace),
        ]);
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
