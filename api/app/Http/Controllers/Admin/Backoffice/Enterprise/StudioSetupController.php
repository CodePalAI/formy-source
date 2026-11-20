<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise;

use App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns\EnterpriseAdminSupport;
use App\Http\Controllers\Controller;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\Studio\StudioTemplate;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioOrgSetup;
use App\Service\Studio\StudioProfile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

/**
 * The organisation's studio set-up from the console: each linked
 * workspace's profile (the emblem included, which only staff set), the
 * profile copied from one workspace to all the others, and a house template
 * copied to all of them.
 */
class StudioSetupController extends Controller
{
    use EnterpriseAdminSupport;

    public function __construct(
        private readonly StudioProfile $profiles,
        private readonly StudioOrgSetup $setup,
    ) {
        $this->middleware(['auth:api', 'admin']);
    }

    public function profile(string $customer, Workspace $workspace): JsonResponse
    {
        $this->linked($this->customer($customer), $workspace);

        return response()->json(['data' => $this->profilePayload($workspace)]);
    }

    public function updateProfile(Request $request, string $customer, Workspace $workspace): JsonResponse
    {
        $model = $this->customer($customer);
        $this->linked($model, $workspace);

        $rules = [
            'logo' => ['sometimes', 'nullable', 'string', Rule::in(array_keys(StudioProfile::LOGOS))],
            'logo_alt_he' => ['sometimes', 'nullable', 'string', 'max:' . StudioProfile::MAX_LENGTH],
        ];
        foreach (StudioProfile::LIMITS as $key => $max) {
            $rules[$key] = ['sometimes', 'nullable', 'array', 'max:' . $max];
            $rules[$key . '.*'] = ['nullable', 'string', 'max:' . StudioProfile::MAX_LENGTH];
        }
        $data = $request->validate($rules);

        $changes = [];
        foreach (array_keys($rules) as $key) {
            if (str_contains($key, '.') || ! array_key_exists($key, $data)) {
                continue;
            }
            $value = $data[$key];
            if (is_array($value)) {
                $value = array_values(array_filter(array_map(static fn ($entry) => is_string($entry) ? trim($entry) : '', $value), static fn (string $entry) => $entry !== ''));
                // An empty phrase list would switch off the phrases found in the library: empty means the default.
                $value = $value === [] ? null : $value;
            } elseif (is_string($value) && trim($value) === '') {
                $value = null;
            }
            $changes[$key] = $value;
        }

        $before = $this->profiles->get($workspace);
        try {
            $after = $changes === [] ? $before : $this->profiles->put($workspace, $changes);
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages(['profile' => $exception->getMessage()]);
        }

        $fields = array_values(array_filter(
            StudioProfile::KEYS,
            static fn (string $key) => array_key_exists($key, $changes) && ($before[$key] ?? null) !== ($after[$key] ?? null),
        ));
        if ($fields !== []) {
            StudioAudit::record(StudioAudit::PROFILE_UPDATED, (int) $workspace->id, $request->user(), null, ['fields' => $fields]);
            $this->audit('enterprise.studio.profile', $model, "Studio profile of workspace {$workspace->name} updated", [
                'workspace_id' => $workspace->id,
                'fields' => $fields,
            ]);
        }

        return response()->json(['data' => $this->profilePayload($workspace)]);
    }

    public function applyProfile(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate([
            'source_workspace_id' => ['required', 'integer'],
        ]);
        $source = $this->linkedWorkspaces($model)->firstWhere('id', (int) $data['source_workspace_id']);
        abort_if($source === null, 404);

        $changed = $this->setup->applyProfile($source, $this->linkedWorkspaces($model), $request->user());
        $this->audit('enterprise.studio.profile_applied', $model, "Studio profile of workspace {$source->name} applied to the customer's workspaces", [
            'source_workspace_id' => $source->id,
            'workspace_ids' => $changed,
        ]);

        return response()->json(['data' => ['changed_workspace_ids' => $changed]]);
    }

    public function templates(string $customer, Workspace $workspace): JsonResponse
    {
        $this->linked($this->customer($customer), $workspace);

        // Read as they are: listing here must not create the neutral template the studio adds on first visit.
        $templates = StudioTemplate::forWorkspace($workspace)->orderByDesc('is_default')->orderBy('created_at')->orderBy('id')->get();

        return response()->json([
            'data' => $templates->map(static fn (StudioTemplate $template) => [
                'id' => $template->id,
                'name' => $template->name,
                'kind' => $template->kindName(),
                'status' => $template->statusName(),
                'is_default' => (bool) $template->is_default,
                'updated_at' => $template->updated_at?->toIso8601String(),
            ])->values()->all(),
        ]);
    }

    public function copyTemplate(Request $request, string $customer): JsonResponse
    {
        $model = $this->customer($customer);
        $data = $request->validate([
            'source_workspace_id' => ['required', 'integer'],
            'template_id' => ['required', 'string'],
            'make_default' => ['sometimes', 'boolean'],
        ]);
        $workspaces = $this->linkedWorkspaces($model);
        $source = $workspaces->firstWhere('id', (int) $data['source_workspace_id']);
        abort_if($source === null, 404);
        $template = Str::isUuid($data['template_id']) ? StudioTemplate::forWorkspace($source)->find($data['template_id']) : null;
        abort_if($template === null, 404);
        abort_if($template->statusName() === StudioTemplate::STATUS_FAILED, 422, trans('studio.template.failed'));

        $makeDefault = (bool) ($data['make_default'] ?? false);
        $outcomes = $this->setup->copyTemplate($template, $workspaces, $makeDefault, $request->user());
        $this->audit('enterprise.studio.template_copied', $model, "Studio template {$template->name} copied to the customer's workspaces", [
            'source_workspace_id' => $source->id,
            'template_id' => $template->id,
            'make_default' => $makeDefault,
            'outcomes' => $outcomes,
        ]);

        return response()->json([
            'data' => collect($outcomes)->map(static fn (string $outcome, int $workspaceId) => [
                'workspace_id' => $workspaceId,
                'outcome' => $outcome,
            ])->values()->all(),
        ]);
    }

    /** @return array<string, mixed> */
    private function profilePayload(Workspace $workspace): array
    {
        return $this->profiles->forEditor($workspace) + [
            'workspace_id' => $workspace->id,
            'logos' => array_keys(StudioProfile::LOGOS),
            // Set from `studio:profile --file`, not here; shown so staff see what applying the profile copies.
            'equivalents' => $this->profiles->equivalents($workspace),
        ];
    }

    private function linked(EnterpriseCustomer $customer, Workspace $workspace): void
    {
        abort_unless(EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $customer->id)
            ->where('workspace_id', $workspace->id)
            ->whereNull('unlinked_at')
            ->exists(), 404);
    }

    /** @return Collection<int, Workspace> the workspaces the customer has linked now */
    private function linkedWorkspaces(EnterpriseCustomer $customer): Collection
    {
        $ids = EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $customer->id)
            ->whereNull('unlinked_at')
            ->pluck('workspace_id');

        return Workspace::query()->whereIn('id', $ids)->orderBy('id')->get()->toBase();
    }
}
