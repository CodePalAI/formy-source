<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\Evidence\EvidenceStepUp;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseAdminView;
use App\Service\Enterprise\EnterpriseLinks;
use App\Service\Studio\StudioAccess;
use App\Service\Studio\StudioProfile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The workspaces a customer's contract covers: who is in each, in what role
 * and how lately, whether Studio is on and the organisation's profile in
 * place. Linking one brings it under the contract; unlinking takes it out
 * (a destructive step-up).
 */
class WorkspaceLinkController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(
        private readonly EnterpriseLinks $links,
        private readonly StudioAccess $studio,
        private readonly StudioProfile $profiles,
    ) {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(string $customer): JsonResponse
    {
        $model = $this->customer($customer);

        $links = EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $model->id)
            ->with(['workspace', 'linkedBy:id,name,email', 'unlinkedBy:id,name,email'])
            ->orderByRaw('unlinked_at IS NULL DESC')
            ->orderBy('id')
            ->get();

        $workspaceIds = $links->pluck('workspace_id')->filter()->unique()->values()->all();
        $members = $this->members($workspaceIds);
        $activity = $this->lastFormActivity($workspaceIds);

        return response()->json([
            'data' => $links->map(function (EnterpriseCustomerWorkspace $link) use ($members, $activity) {
                $workspace = $link->workspace;
                $people = $members[$link->workspace_id] ?? [];

                return [
                    'id' => $link->id,
                    'workspace_id' => $link->workspace_id,
                    'name' => $workspace?->name,
                    'icon' => $workspace?->icon,
                    'live' => $link->unlinked_at === null,
                    'source' => $link->source,
                    'linked_at' => $link->linked_at?->toIso8601String(),
                    'linked_by' => EnterpriseAdminView::user($link->linkedBy),
                    'unlinked_at' => $link->unlinked_at?->toIso8601String(),
                    'unlinked_by' => EnterpriseAdminView::user($link->unlinkedBy),
                    'members' => $people,
                    'members_count' => count($people),
                    'last_seen_at' => collect($people)->pluck('last_seen_at')->filter()->max(),
                    'last_form_at' => $activity[$link->workspace_id] ?? null,
                    'studio' => $workspace === null ? null : [
                        'enabled' => $this->studio->contractGrants($workspace) || $this->studio->workspaceEnabled($workspace),
                        'profile_applied' => $this->profiles->get($workspace) !== [],
                    ],
                ];
            })->values()->all(),
        ]);
    }

    public function store(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate([
            'workspace_id' => ['required', 'integer', 'exists:workspaces,id'],
        ]);

        $workspace = Workspace::query()->findOrFail($data['workspace_id']);
        $link = $this->links->link($model, $workspace, $request->user());
        $this->audit('enterprise.workspace.link', $model, "Workspace {$workspace->name} linked", [
            'workspace_id' => $workspace->id,
            'link_id' => $link->id,
        ]);

        return response()->json(['data' => ['id' => $link->id, 'workspace_id' => $workspace->id]], 201);
    }

    public function destroy(Request $request, string $customer, EnterpriseCustomerWorkspace $link): JsonResponse
    {
        $model = $this->customer($customer);
        abort_unless((int) $link->enterprise_customer_id === (int) $model->id, 404);
        $request->validate([
            'step_up_id' => ['nullable', 'string'],
            'target' => ['nullable', 'string'],
        ]);
        $this->requireStepUp($request, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE, 'link:' . $link->id);

        $this->links->unlink($link, $request->user());
        $this->audit('enterprise.workspace.unlink', $model, 'Workspace ' . ($link->workspace?->name ?? $link->workspace_id) . ' unlinked', [
            'workspace_id' => $link->workspace_id,
            'link_id' => $link->id,
        ]);

        return response()->json(['ok' => true]);
    }

    /**
     * @param  list<int>  $workspaceIds
     * @return array<int, list<array<string, mixed>>>
     */
    private function members(array $workspaceIds): array
    {
        if ($workspaceIds === []) {
            return [];
        }

        $rows = DB::table('user_workspace')
            ->join('users', 'users.id', '=', 'user_workspace.user_id')
            ->whereIn('user_workspace.workspace_id', $workspaceIds)
            ->orderBy('users.id')
            ->get([
                'user_workspace.workspace_id',
                'user_workspace.role',
                'users.id',
                'users.name',
                'users.email',
                'users.last_seen_at',
            ]);

        $byWorkspace = [];
        foreach ($rows as $row) {
            $byWorkspace[(int) $row->workspace_id][] = [
                'id' => (int) $row->id,
                'name' => $row->name,
                'email' => $row->email,
                'role' => $row->role,
                'last_seen_at' => $row->last_seen_at === null ? null : Carbon::parse($row->last_seen_at)->toIso8601String(),
            ];
        }

        return $byWorkspace;
    }

    /**
     * @param  list<int>  $workspaceIds
     * @return array<int, string>
     */
    private function lastFormActivity(array $workspaceIds): array
    {
        if ($workspaceIds === []) {
            return [];
        }

        return DB::table('forms')
            ->whereIn('workspace_id', $workspaceIds)
            ->whereNull('deleted_at')
            ->groupBy('workspace_id')
            ->selectRaw('workspace_id, MAX(updated_at) as last_at')
            ->get()
            ->mapWithKeys(fn ($row) => [(int) $row->workspace_id => Carbon::parse($row->last_at)->toIso8601String()])
            ->all();
    }
}
