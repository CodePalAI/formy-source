<?php

namespace App\Http\Controllers\Forms;

use App\Exceptions\BatchFillException;
use App\Http\Controllers\Controller;
use App\Models\BatchFill\BatchFillList;
use App\Models\BatchFill\BatchFillRun;
use App\Models\BatchFill\BatchFillRunItem;
use App\Models\Forms\Form;
use App\Service\Plans\PlanPolicy;
use App\Services\BatchFill\BatchFillCellNormalizer;
use App\Services\BatchFill\BatchFillChecker;
use App\Services\BatchFill\BatchFillEligibility;
use App\Services\BatchFill\BatchFillFields;
use App\Services\BatchFill\BatchFillListService;
use App\Services\BatchFill\BatchFillNumbering;
use App\Services\BatchFill\BatchFillRunService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Batch fill (מילוי מרוכז): a form's saved list, its dry run, and its runs.
 *
 * Every endpoint needs the right to change the form, so a read-only member
 * neither sees nor runs it. Reading the state is allowed on any plan, so the
 * tab can explain what the feature does and where it is available; changing
 * anything needs the plan.
 */
class BatchFillController extends Controller
{
    public function __construct(
        private readonly BatchFillListService $lists,
        private readonly BatchFillRunService $runs,
        private readonly BatchFillEligibility $eligibility,
    ) {
    }

    public function show(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);
        $workspace = $form->workspace;

        $list = BatchFillList::query()->where('form_id', $form->id)->first();
        $active = $this->runs->active($form);
        $last = BatchFillRun::query()
            ->where('form_id', $form->id)
            ->whereNotNull('shared_values')
            ->latest('id')
            ->first();

        $fields = BatchFillFields::writable($form);
        // The numbers the next rows will get, formatted as the form stores
        // them, so a ticked row can show its own before anything is checked.
        $upcoming = BatchFillNumbering::expected($form, (int) config('batch_fill.max_run_rows', 500));

        return response()->json([
            'enabled' => BatchFillEligibility::deploymentEnabled(),
            'entitled' => BatchFillEligibility::deploymentEnabled() && PlanPolicy::workspaceHasFeature($workspace, PlanPolicy::BATCH_FILL_FEATURE),
            'plan' => [
                'target_plan' => PlanPolicy::minimumTierForFeature(PlanPolicy::BATCH_FILL_FEATURE),
                'trial_withheld' => in_array(PlanPolicy::BATCH_FILL_FEATURE, PlanPolicy::trialWithheldFeatures($workspace), true),
            ],
            'form_revision' => $form->definition_revision,
            'eligibility' => $this->eligibility->evaluate($form),
            'fields' => [
                'writable' => array_keys($fields),
                'automatic' => array_values(array_map(
                    static fn (array $field): string => (string) $field['id'],
                    array_filter(BatchFillFields::topLevel($form), [BatchFillFields::class, 'isAutomatic']),
                )),
                'running_number' => $upcoming === null ? null : [
                    'field_id' => $upcoming['field_id'],
                    'field_name' => $upcoming['field_name'],
                    'next' => $upcoming['from'],
                    'upcoming' => $upcoming['values'],
                ],
            ],
            'list' => $this->lists->present($form, $list),
            'active_run' => $active ? $this->presentRun($active, true) : null,
            'last_run' => $last ? [
                'uuid' => $last->uuid,
                'created_at' => $last->created_at?->toIso8601String(),
                'shared_values' => (object) ($last->shared_values ?? []),
            ] : null,
            'previous_run' => $this->previousSharedValues($form, $last),
            'limits' => [
                'max_list_rows' => (int) config('batch_fill.max_list_rows'),
                'max_list_columns' => (int) config('batch_fill.max_list_columns'),
                'max_run_rows' => (int) config('batch_fill.max_run_rows'),
                'max_cell_length' => (int) config('batch_fill.max_cell_length'),
            ],
        ]);
    }

    public function saveList(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);
        BatchFillEligibility::assertAvailable($form->workspace);
        $this->assertListEditable($form);

        $request->validate([
            'version' => ['required', 'integer', 'min:0'],
            'columns' => ['present', 'array'],
            'rows' => ['present', 'array'],
        ]);

        $list = $this->lists->save(
            $request->user(),
            $form,
            (int) $request->input('version'),
            (array) $request->input('columns', []),
            (array) $request->input('rows', []),
        );

        return response()->json(['list' => $this->lists->present($form, $list)]);
    }

    public function deleteList(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);
        $request->validate(['version' => ['required', 'integer', 'min:1']]);

        $this->lists->delete($form, (int) $request->input('version'));

        return response()->json(['list' => null]);
    }

    /**
     * Read pasted or imported cells the way the list will store them, for the
     * preview shown before anything is added. Nothing is saved.
     */
    public function normalize(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);
        BatchFillEligibility::assertAvailable($form->workspace);

        $request->validate([
            'columns' => ['required', 'array', 'max:' . (int) config('batch_fill.max_list_columns', 30)],
            'columns.*' => ['nullable', 'string'],
            'rows' => ['required', 'array', 'max:' . (int) config('batch_fill.max_list_rows', 1000)],
            'rows.*' => ['array'],
        ]);

        $fields = BatchFillFields::writable($form);
        $columns = (array) $request->input('columns');
        $rows = [];
        $sensitive = [];
        foreach ((array) $request->input('rows') as $cells) {
            $values = [];
            $problems = [];
            foreach (array_values((array) $cells) as $index => $raw) {
                $id = $columns[$index] ?? null;
                if (!is_string($id) || !isset($fields[$id])) {
                    continue;
                }
                $result = BatchFillCellNormalizer::normalize($fields[$id], $raw);
                if ($result['empty']) {
                    continue;
                }
                if (!$result['ok']) {
                    $problems[$id] = [
                        'reason' => $result['reason'],
                        'options' => $result['options'],
                    ];
                    if ($result['reason'] !== BatchFillCellNormalizer::CARD_NUMBER) {
                        $values[$id] = $result['value'];
                    }

                    continue;
                }
                if ($result['sensitive']) {
                    $sensitive[$id] = true;
                }
                $values[$id] = $result['value'];
            }
            $rows[] = ['values' => (object) $values, 'problems' => (object) $problems];
        }

        return response()->json([
            'rows' => $rows,
            'sensitive' => array_keys($sensitive),
        ]);
    }

    public function check(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);
        BatchFillEligibility::assertAvailable($form->workspace);
        $list = $this->requireList($form, $request->input('list_version'));

        $blockers = $this->eligibility->blockers($form);
        if ($blockers !== []) {
            throw BatchFillException::ineligible($blockers);
        }

        return response()->json(app(BatchFillChecker::class)->check($form, $list, $request->all()));
    }

    public function storeRun(Request $request, Form $form): JsonResponse
    {
        [$run, $created] = $this->runs->create($request->user(), $form, $request->all());

        return response()->json(['run' => $this->presentRun($run->fresh(), true)], $created ? 201 : 200);
    }

    public function indexRuns(Request $request, Form $form): JsonResponse
    {
        $this->authorize('update', $form);

        $runs = BatchFillRun::query()
            ->where('form_id', $form->id)
            ->with('creator:id,name')
            ->latest('id')
            ->limit(20)
            ->get();

        return response()->json([
            'runs' => $runs->map(fn (BatchFillRun $run): array => $this->presentRun($run, false))->values(),
        ]);
    }

    public function showRun(Request $request, Form $form, string $run): JsonResponse
    {
        $this->authorize('update', $form);

        return response()->json(['run' => $this->presentRun($this->findRun($form, $run), true)]);
    }

    public function retryRun(Request $request, Form $form, string $run): JsonResponse
    {
        $updated = $this->runs->retry($request->user(), $this->findRun($form, $run), $request->input('items', []));

        return response()->json(['run' => $this->presentRun($updated, true)]);
    }

    public function resumeRun(Request $request, Form $form, string $run): JsonResponse
    {
        $updated = $this->runs->resume($request->user(), $this->findRun($form, $run), $request->input('form_revision'));

        return response()->json(['run' => $this->presentRun($updated, true)]);
    }

    public function cancelRun(Request $request, Form $form, string $run): JsonResponse
    {
        $updated = $this->runs->cancel($request->user(), $this->findRun($form, $run));

        return response()->json(['run' => $this->presentRun($updated, true)]);
    }

    private function findRun(Form $form, string $uuid): BatchFillRun
    {
        return BatchFillRun::query()->where('form_id', $form->id)->where('uuid', $uuid)->firstOrFail();
    }

    private function requireList(Form $form, mixed $version): BatchFillList
    {
        $list = BatchFillList::query()->where('form_id', $form->id)->first();
        if ($list === null || !is_numeric($version) || (int) $version !== $list->version) {
            throw BatchFillException::listConflict($list, null);
        }

        return $list;
    }

    /**
     * A list on a form that can no longer be batch filled stays readable, so
     * the owner keeps their roster, but is not edited further until the form
     * is eligible again. A form with no list yet can only start one if it is
     * eligible.
     */
    private function assertListEditable(Form $form): void
    {
        $blockers = $this->eligibility->blockers($form);
        if ($blockers !== []) {
            throw BatchFillException::ineligible($blockers);
        }
    }

    /**
     * The shared values of the run before the last one, which the tab uses to
     * tell a value that stays the same every month from one that changes.
     *
     * @return array<string, mixed>|null
     */
    private function previousSharedValues(Form $form, ?BatchFillRun $last): ?array
    {
        if ($last === null) {
            return null;
        }
        $previous = BatchFillRun::query()
            ->where('form_id', $form->id)
            ->whereNotNull('shared_values')
            ->where('id', '<', $last->id)
            ->latest('id')
            ->first();

        return $previous ? ['shared_values' => (object) ($previous->shared_values ?? [])] : null;
    }

    /**
     * @return array<string, mixed>
     */
    private function presentRun(BatchFillRun $run, bool $withItems): array
    {
        $run->loadMissing('creator:id,name');
        $payload = [
            'uuid' => $run->uuid,
            'status' => $run->status,
            'pause_reason' => $run->pause_reason,
            'resume_at' => $run->resume_at?->toIso8601String(),
            'total' => $run->total,
            'created_count' => $run->created_count,
            'failed_count' => $run->failed_count,
            'options' => (object) ($run->options ?? []),
            'form_revision' => $run->form_revision,
            'created_by' => $run->creator ? ['id' => $run->creator->id, 'name' => (string) $run->creator->name] : null,
            'created_at' => $run->created_at?->toIso8601String(),
            'started_at' => $run->started_at?->toIso8601String(),
            'finished_at' => $run->finished_at?->toIso8601String(),
        ];

        if ($withItems) {
            $payload['items'] = $run->items()
                ->with('submission:id,public_id,created_at')
                ->get()
                ->map(static fn (BatchFillRunItem $item): array => [
                    'id' => $item->id,
                    'position' => $item->position,
                    'row_key' => $item->row_key,
                    'status' => $item->status,
                    'submission_id' => $item->submission_id,
                    'submission_created_at' => $item->submission?->created_at?->toIso8601String(),
                    'number' => $item->submission_number,
                    'errors' => $item->errors === null ? null : (object) $item->errors,
                    'overridden' => $item->overridden ?? [],
                    'values' => $item->status === BatchFillRunItem::STATUS_FAILED ? (object) ($item->values ?? []) : null,
                ])
                ->values()
                ->all();
        }

        return $payload;
    }
}
