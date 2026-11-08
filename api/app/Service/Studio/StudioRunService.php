<?php

namespace App\Service\Studio;

use App\Jobs\Studio\ApplyStudioRunItem;
use App\Jobs\Studio\CompileStudioPlan;
use App\Jobs\Studio\PreviewStudioRun;
use App\Jobs\Studio\SendStudioRunCompletedMail;
use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Studio\Power\StudioPower;
use Illuminate\Bus\Batch;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * A run's life: created from a request, compiled, edited, previewed,
 * started as a batch of one job per document, counted while it runs, and
 * finished — with an email when asked for.
 */
class StudioRunService
{
    public function __construct(
        private StudioScope $scope,
        private StudioOccurrences $occurrences,
        private StudioPlanAnnotator $annotator,
    ) {
    }

    /**
     * @param  list<string>|null  $documentIds
     * @param  array<string, mixed>|null  $filter
     */
    public function create(Workspace $workspace, User $user, string $instruction, ?array $documentIds, ?array $filter): StudioRun
    {
        $scope = $this->scope->resolve($workspace, $documentIds, $filter);
        $max = (int) config('studio.runs.max_documents', 2000);

        abort_if($scope['total'] === 0, 422, trans('studio.run.empty_scope'));
        abort_if($scope['total'] > $max, 422, trans('studio.run.scope_too_large', ['count' => $max]));

        // A change request is charged once, here, whatever it runs on; the
        // model calls that plan, preview and apply it are free.
        // Asked of the whole library on purpose (no forms named, no filter): planned again, it is asked of the library again.
        $asked = $documentIds === null && $scope['filter'] === null ? ['library' => true] : [];
        $run = DB::transaction(function () use ($workspace, $user, $instruction, $scope, $asked) {
            $run = StudioRun::create([
                'workspace_id' => $workspace->id,
                'instruction' => Str::limit(trim($instruction), 2000, ''),
                'scope' => $scope + $asked,
                'options' => ['notify_email' => false, 'auto_approve_green' => false],
                'status' => StudioRun::STATUS_PLANNING,
                'plan_status' => StudioRun::PLAN_COMPILING,
                'counts' => ['total' => $scope['total']],
                'created_by' => $user->id,
            ]);

            app(StudioAiUsage::class)->charge($workspace, $user, EnterpriseAiQuota::OP_STUDIO_RUN, StudioAiUsage::runKey($run->id), [
                'source_type' => 'studio_run',
                'source_id' => $run->id,
                'meta' => ['documents' => $scope['total']],
            ]);

            return $run;
        });

        StudioAudit::record(StudioAudit::RUN_CREATED, $workspace->id, $user, $run, [
            'run_id' => $run->id,
            'documents' => $scope['total'],
        ]);

        if (config('studio.plan.compile_mode') === 'sync') {
            CompileStudioPlan::dispatchSync($run->id);
        } else {
            CompileStudioPlan::dispatch($run->id);
        }

        return $run->fresh();
    }

    /**
     * A run whose plan a chat turn already made and validated: no compile
     * job, the plan is ready to review. Bound, like every plan, to the
     * versions of the documents it was made from.
     *
     * @param  list<string>  $documentIds
     * @param  array<string, mixed>  $plan  annotated, validated, summarised
     * @param  array<string, mixed>  $trace
     */
    /**
     * @param  list<string>  $documentIds  the forms the plan changes
     * @param  list<string>|null  $candidateIds  the forms the request was about, when the plan was narrowed to
     *                                            where its text is: an edit that turns a rule on looks there again
     */
    public function createPlanned(Workspace $workspace, ?User $user, string $instruction, array $documentIds, array $plan, array $trace, ?array $candidateIds = null): StudioRun
    {
        $scope = $this->scope->resolve($workspace, $documentIds, null);
        if ($candidateIds !== null && count($candidateIds) > $scope['total']) {
            $scope['candidate_ids'] = array_values($candidateIds);
        }
        $max = (int) config('studio.runs.max_documents', 2000);

        abort_if($scope['total'] === 0, 422, trans('studio.run.empty_scope'));
        abort_if($scope['total'] > $max, 422, trans('studio.run.scope_too_large', ['count' => $max]));

        $run = StudioRun::create([
            'workspace_id' => $workspace->id,
            'instruction' => Str::limit(trim($instruction), 2000, ''),
            'scope' => $scope,
            'options' => ['notify_email' => false, 'auto_approve_green' => false],
            'status' => StudioRun::STATUS_PLANNED,
            'plan_status' => StudioRun::PLAN_READY,
            'counts' => ['total' => $scope['total']],
            'created_by' => $user?->id,
            'model' => (string) config('studio.chat.model'),
        ]);

        $plan = app(StudioPlanCompiler::class)->withLogoPicture($run, $plan);
        $plan['decisions_digest'] = $this->occurrences->decisionsDigest($run);

        $run->forceFill([
            'plan' => $plan,
            'plan_hash' => StudioPlan::hash($plan),
            'scope' => $scope + ['versions_sha256' => $this->scopeVersions($run)],
            'llm_trace' => $trace,
        ])->save();

        StudioAudit::record(StudioAudit::RUN_CREATED, $workspace->id, $user, $run, [
            'run_id' => $run->id,
            'documents' => $scope['total'],
            'from' => 'chat',
        ]);

        app(StudioPlanCompiler::class)->indexOccurrences($run);
        app(StudioForecaster::class)->queue($run);

        return $run->fresh();
    }

    /**
     * @param  array<string, mixed>  $before
     * @param  array<string, mixed>  $plan
     */
    private function rescope(StudioRun $run, array $before, array $plan): void
    {
        $candidates = ($run->scope ?? [])['candidate_ids'] ?? null;
        if (! is_array($candidates) || json_encode(StudioPlan::executable($before)) === json_encode(StudioPlan::executable($plan))) {
            return;
        }

        $workspace = Workspace::query()->findOrFail($run->workspace_id);
        $texts = [];
        foreach (array_chunk($candidates, 500) as $chunk) {
            StudioDocument::query()->whereIn('id', $chunk)->whereNotNull('current_version_id')
                ->with('currentVersion:id,document_id,text_excerpt')
                ->get(['id', 'current_version_id'])
                ->each(function (StudioDocument $document) use (&$texts) {
                    $texts[(string) $document->id] = (string) ($document->currentVersion?->text_excerpt ?? '');
                });
        }

        $ids = app(StudioCandidates::class)->affected($plan, $texts) ?? $candidates;
        $scope = $this->scope->resolve($workspace, $ids, null);
        if ($scope['document_ids'] === $run->scopedDocumentIds()) {
            return;
        }
        $max = (int) config('studio.runs.max_documents', 2000);
        abort_if($scope['total'] > $max, 422, trans('studio.run.scope_too_large', ['count' => $max]));

        $run->forceFill([
            'scope' => $scope + ['candidate_ids' => $candidates],
            'counts' => ['total' => $scope['total']] + (array) ($run->counts ?? []),
        ])->save();
        $run->forceFill(['scope' => $run->scope + ['versions_sha256' => $this->scopeVersions($run)]])->save();
    }

    /**
     * The scope the request behind a run was asked with, in `POST /chat`'s
     * own shape, so it can be planned again over the same forms: null is the
     * whole library (asked of it on purpose), else the forms it named or the
     * filter it was asked under. A request made in the chat says it as its
     * turn kept it; one whose asking is not known is given the forms the run
     * was about, so planning it again never reaches past them.
     *
     * @return array{document_ids: list<string>}|array{filter: array<string, mixed>}|null
     */
    public function requestScope(StudioRun $run): ?array
    {
        $scope = (array) ($run->scope ?? []);
        $turnId = data_get($run->llm_trace, 'chat.turn_id');
        $turn = is_string($turnId) && Str::isUuid($turnId)
            ? StudioChatMessage::query()->where('workspace_id', $run->workspace_id)->whereKey($turnId)->first(['id', 'payload'])
            : null;
        $payload = (array) ($turn?->payload ?? []);

        // Asked of "these forms" (the answer before it, within a selection): planned again, it is its own forms, never the wider selection.
        if ($turn !== null && data_get($run->llm_trace, 'chat.understood.scope.target') === 'previous') {
            return ['document_ids' => array_values(array_map('strval', (array) ($scope['candidate_ids'] ?? $scope['document_ids'] ?? [])))];
        }
        if ($turn !== null && array_key_exists('selection', $payload)) {
            return StudioScope::asRequest(is_array($payload['selection']) ? $payload['selection'] : null);
        }

        if (($scope['library'] ?? false) === true) {
            return null;
        }
        if (is_array($scope['filter'] ?? null) && $scope['filter'] !== []) {
            return ['filter' => $scope['filter']];
        }

        return ['document_ids' => array_values(array_map('strval', (array) ($scope['candidate_ids'] ?? $scope['document_ids'] ?? [])))];
    }

    /**
     * The versions a plan was made from: one hash over every document in
     * scope and the version it is at. A run started after any of them moved
     * would carry out a plan nobody reviewed for those files.
     */
    public function scopeVersions(StudioRun $run): string
    {
        $pairs = $this->scope->documents($run)->orderBy('id')->get(['id', 'current_version_id'])
            ->map(static fn (StudioDocument $document) => $document->id . ':' . $document->current_version_id)
            ->implode('|');

        return hash('sha256', $pairs);
    }

    /**
     * Apply a person's edits to the plan: rule fields, answers, occurrence
     * decisions and bulk acceptance of suggestions. Any of them moves the
     * plan hash, and a moved hash makes an earlier preview stale.
     *
     * @param  list<array<string, mixed>>  $rules
     * @param  array<string, mixed>  $answers
     * @param  array<string, ?string>  $decisions
     */
    public function updatePlan(StudioRun $run, array $rules, array $answers, array $decisions, ?array $acceptSuggestions): StudioRun
    {
        $this->assertEditable($run);

        $before = (array) $run->plan;
        // Whether the engine writes Arabic now, not when the plan was made (an engine upgraded,
        // or rolled back): an Arabic row is locked, or can be switched on, by it. An engine that
        // did not answer (its version unknown) changes nothing: the plan keeps what it knew.
        $writes = $this->writesArabic();
        $plan = StudioPlan::patch(($writes === null ? [] : ['arabic_write' => $writes]) + $before, $rules, $answers);

        if ($decisions !== []) {
            $this->occurrences->decide($run, $decisions);
        }
        if ($acceptSuggestions !== null) {
            $class = $acceptSuggestions['class'] ?? null;
            $this->occurrences->acceptSuggestions($run, is_string($class) ? $class : null);
        }

        // A changed legal policy changes every legal suggestion; the model's
        // own answers are kept on the rows, so this needs no new model call.
        if ($this->policies($before) !== $this->policies($plan)) {
            $this->occurrences->repolicy($run, $plan);
        }

        // A plan narrowed to the forms its text is in looks again when what
        // it changes changes, so a rule turned on reaches its own forms.
        $this->rescope($run, $before, $plan);

        // Counts follow whatever a person edited; the occurrence review
        // follows a rename's find/replace and lists, keeping review done.
        $reindex = $this->renameShape($before) !== $this->renameShape($plan);
        if ($reindex || json_encode(StudioPlan::executable($before)) !== json_encode(StudioPlan::executable($plan))) {
            $plan = $this->annotator->annotate($run, $plan);
        }

        if ($reindex) {
            $run->forceFill(['plan' => $plan])->save();
            app(StudioPlanCompiler::class)->indexOccurrences($run);
        }

        // Each Arabic row as it is now, on every save: one given its Arabic can be switched on
        // (and stays off until it is); one the engine cannot write is locked.
        $plan = StudioPlanSummary::render(StudioPlan::withArabicState($plan));
        $plan['decisions_digest'] = $this->occurrences->decisionsDigest($run);
        $hash = StudioPlan::hash($plan);

        $moved = $hash !== $run->plan_hash;
        $run->forceFill([
            'plan' => $plan,
            'plan_hash' => $hash,
            'status' => $moved ? StudioRun::STATUS_PLANNED : $run->status,
            'preview_status' => $moved && $run->preview_status !== null ? 'stale' : $run->preview_status,
        ])->save();

        if ($moved) {
            app(StudioForecaster::class)->queue($run);
        }

        return $run;
    }

    /**
     * @param  list<string>  $documentIds
     */
    public function preview(StudioRun $run, array $documentIds): StudioRun
    {
        $this->assertEditable($run);
        abort_unless(StudioPlan::hasEnabledRules((array) $run->plan), 409, trans('studio.run.nothing_enabled'));

        $max = (int) config('studio.preview.samples', 3);
        abort_if(count($documentIds) > $max, 422, trans('studio.run.preview_too_many', ['count' => $max]));

        $ids = $documentIds !== []
            ? $this->scope->documents($run)->whereIn('id', $documentIds)->pluck('id')->map(fn ($id) => (string) $id)->all()
            : $this->samples($run, $max);

        abort_if($ids === [], 422, trans('studio.run.empty_scope'));

        DB::transaction(function () use ($run, $ids) {
            $run->items()->preview()->delete();

            foreach ($ids as $id) {
                $document = StudioDocument::query()->find($id);
                StudioRunItem::create([
                    'run_id' => $run->id,
                    'document_id' => $id,
                    'is_preview' => true,
                    'base_version_id' => $document?->current_version_id,
                    'status' => StudioRunItem::STATUS_PENDING,
                ]);
            }

            $run->forceFill(['status' => StudioRun::STATUS_PREVIEWING, 'preview_status' => 'running'])->save();
        });

        PreviewStudioRun::dispatch($run->id);

        return $run->fresh();
    }

    /**
     * Approve the plan as it stands and run it over every document.
     *
     * @param  array<string, mixed>  $answers
     */
    public function start(StudioRun $run, User $user, bool $notify, bool $autoApproveGreen, ?string $planHash, array $answers): StudioRun
    {
        return $this->starting($run, fn (StudioRun $run) => $this->begin($run, $user, $notify, $autoApproveGreen, $planHash, $answers));
    }

    /**
     * One start at a time for a run. A start, or a run of the failed documents
     * again, that arrives while another is under way (a second tab, a request
     * sent twice) is told the run is already going; one that read the run
     * before the other began is judged by the run as it is now.
     *
     * @param  callable(StudioRun): StudioRun  $then
     */
    private function starting(StudioRun $run, callable $then): StudioRun
    {
        $lock = Cache::lock('studio:start:' . $run->id, 120);
        abort_unless($lock->get(), 409, trans('studio.run.already_running'));

        try {
            return $then($run->refresh());
        } finally {
            $lock->release();
        }
    }

    /**
     * @param  array<string, mixed>  $answers
     */
    private function begin(StudioRun $run, User $user, bool $notify, bool $autoApproveGreen, ?string $planHash, array $answers): StudioRun
    {
        abort_if($run->status === StudioRun::STATUS_RUNNING, 409, trans('studio.run.already_running'));
        abort_if(count($run->scopedDocumentIds()) > ($max = (int) config('studio.runs.max_documents', 2000)), 422, trans('studio.run.scope_too_large', ['count' => $max]));
        $this->assertEditable($run);

        if ($planHash !== null && $planHash !== $run->plan_hash) {
            throw new HttpException(409, trans('studio.run.plan_changed'));
        }

        $bound = $run->scope['versions_sha256'] ?? null;
        if (is_string($bound) && $bound !== $this->scopeVersions($run)) {
            throw new \Illuminate\Http\Exceptions\HttpResponseException(response()->json([
                'message' => trans('studio.run.plan_stale'),
                'code' => 'plan_stale',
            ], 409));
        }

        if ($answers !== []) {
            $run = $this->updatePlan($run, [], $answers, [], null);
        }

        // The engine as it is now, whatever the plan stored when it was made: an Arabic row it
        // does not write (an engine rolled back) is locked and left out of the run. An engine that
        // did not answer (its version unknown) is not known not to: the plan runs as approved.
        $plan = (array) $run->plan;
        if ($this->writesArabic() === false && collect((array) ($plan['rules'] ?? []))->contains(static fn ($rule) => is_array($rule)
            && ($rule['type'] ?? null) === 'rename_entity' && ($rule['language'] ?? 'he') === 'ar' && ($rule['enabled'] ?? false))) {
            $plan = StudioPlanSummary::render(StudioPlan::withArabicState(['arabic_write' => false] + $plan));
            $run->forceFill(['plan' => $plan, 'plan_hash' => StudioPlan::hash($plan)])->save();
        }
        abort_unless(StudioPlan::hasEnabledRules($plan), 409, trans('studio.run.nothing_enabled'));

        if (StudioPlan::unansweredBlocking($plan) !== []) {
            throw new HttpException(409, trans('studio.run.questions_unanswered'));
        }

        $documents = $this->scope->documents($run)->get(['id', 'current_version_id']);

        DB::transaction(function () use ($run, $user, $notify, $autoApproveGreen, $documents) {
            $run->items()->execution()->delete();

            foreach ($documents->chunk(500) as $chunk) {
                StudioRunItem::query()->insert($chunk->map(fn (StudioDocument $document) => [
                    'id' => (string) Str::orderedUuid(),
                    'run_id' => $run->id,
                    'document_id' => $document->id,
                    'is_preview' => false,
                    'base_version_id' => $document->current_version_id,
                    'status' => StudioRunItem::STATUS_PENDING,
                    'created_at' => now(),
                    'updated_at' => now(),
                ])->values()->all());
            }

            $run->forceFill([
                'approved_plan_hash' => $run->plan_hash,
                'approved_by' => $user->id,
                'approved_at' => now(),
                'options' => array_merge($run->options ?? [], [
                    'notify_email' => $notify,
                    'auto_approve_green' => $autoApproveGreen,
                ]),
                'status' => StudioRun::STATUS_RUNNING,
                'started_at' => now(),
                'finished_at' => null,
                'counts' => ['total' => $documents->count()],
            ])->save();
        });

        StudioAudit::record(StudioAudit::RUN_APPROVED, $run->workspace_id, $user, $run, [
            'run_id' => $run->id,
            'plan_hash' => $run->plan_hash,
            'documents' => $documents->count(),
            'notify_email' => $notify,
        ]);

        $this->dispatchBatch($run);

        return $run->fresh();
    }

    /**
     * Run the red documents again — failures and timeouts — under the plan
     * that was approved, in a batch of their own. Everything else keeps its
     * result.
     */
    public function retryFailed(StudioRun $run): StudioRun
    {
        return $this->starting($run, fn (StudioRun $run) => $this->retry($run));
    }

    private function retry(StudioRun $run): StudioRun
    {
        abort_unless(in_array($run->status, [
            StudioRun::STATUS_COMPLETED,
            StudioRun::STATUS_COMPLETED_WITH_ISSUES,
            StudioRun::STATUS_CANCELLED,
        ], true), 409, trans('studio.run.not_editable'));

        $failed = $run->items()->execution()->where('status', StudioRunItem::STATUS_RED)->pluck('id');
        abort_if($failed->isEmpty(), 409, trans('studio.run.nothing_to_retry'));

        DB::transaction(function () use ($run, $failed) {
            StudioRunItem::query()->whereIn('id', $failed)->update([
                'status' => StudioRunItem::STATUS_PENDING,
                'grade' => null,
                'qa' => null,
                'changes' => null,
                'decisions' => null,
                'preview_paths' => null,
                'result_version_id' => null,
                'error' => null,
                'started_at' => null,
                'finished_at' => null,
                'updated_at' => now(),
            ]);

            $run->forceFill([
                'status' => StudioRun::STATUS_RUNNING,
                'finished_at' => null,
                'counts' => $this->counts($run) + ['finalized' => false],
                // Closed again, it is told again: the email the person asked for says how it ends now.
                'notified_at' => null,
            ])->save();
        });

        $this->dispatchBatch($run, $failed->map(fn ($id) => (string) $id)->all());

        return $run->fresh();
    }

    public function cancel(StudioRun $run): StudioRun
    {
        abort_unless(in_array($run->status, [StudioRun::STATUS_RUNNING, StudioRun::STATUS_PREVIEWING, StudioRun::STATUS_PLANNING], true), 409, trans('studio.run.not_running'));

        if ($run->batch_id !== null && ($batch = Bus::findBatch($run->batch_id)) !== null) {
            $batch->cancel();
        }

        $run->items()->where('status', StudioRunItem::STATUS_PENDING)->update([
            'status' => StudioRunItem::STATUS_SKIPPED,
            'finished_at' => now(),
            'updated_at' => now(),
        ]);

        $run->forceFill([
            'status' => StudioRun::STATUS_CANCELLED,
            'preview_status' => $run->preview_status === 'running' ? null : $run->preview_status,
            'finished_at' => now(),
            'counts' => $this->counts($run),
        ])->save();

        return $run;
    }

    /**
     * Close a run once every item has been processed: final counts, status,
     * audit, and the email when it was asked for. Safe to call twice.
     */
    public function finalize(string $runId): void
    {
        // The batch callback, the watchdog and a progress poll can all decide
        // a run is done at the same moment; one of them closes it, once.
        Cache::lock('studio:finalize:' . $runId, 60)->get(fn () => $this->close($runId));
    }

    private function close(string $runId): void
    {
        $run = StudioRun::find($runId);

        if ($run === null || ! in_array($run->status, [StudioRun::STATUS_RUNNING, StudioRun::STATUS_CANCELLED], true)) {
            return;
        }

        if ((bool) (($run->counts ?? [])['finalized'] ?? false)) {
            return;
        }

        // A batch can report in long after the fact (a job whose worker died
        // fails only when the queue gives up on it). While anything is still
        // waiting or processing, the batch that owns it closes the run.
        if ($run->items()->execution()->whereIn('status', [StudioRunItem::STATUS_PENDING, StudioRunItem::STATUS_PROCESSING])->exists()) {
            return;
        }

        $counts = $this->counts($run);

        $status = match (true) {
            $run->status === StudioRun::STATUS_CANCELLED => StudioRun::STATUS_CANCELLED,
            $counts['red'] > 0 => StudioRun::STATUS_COMPLETED_WITH_ISSUES,
            default => StudioRun::STATUS_COMPLETED,
        };

        $run->forceFill([
            'status' => $status,
            'finished_at' => $run->finished_at ?? now(),
            'counts' => $counts + ['finalized' => true],
        ])->save();

        StudioAudit::record(StudioAudit::RUN_EXECUTED, $run->workspace_id, null, $run, [
            'run_id' => $run->id,
            'status' => $status,
            'counts' => $counts,
        ]);

        // Queued, tried again on a failure, and sent once (SendStudioRunCompletedMail).
        if ($run->option('notify_email') && $run->notified_at === null) {
            SendStudioRunCompletedMail::dispatch($run->id);
        }
    }

    /**
     * @return array<string, int>
     */
    public function counts(StudioRun $run): array
    {
        $byStatus = $run->items()->execution()->toBase()
            ->selectRaw('status, COUNT(*) AS n')->groupBy('status')->pluck('n', 'status')->map(fn ($n) => (int) $n)->all();
        $byGrade = $run->items()->execution()->whereNotNull('grade')->toBase()
            ->selectRaw('grade, COUNT(*) AS n')->groupBy('grade')->pluck('n', 'grade')->map(fn ($n) => (int) $n)->all();

        $total = array_sum($byStatus);
        $pending = $byStatus[StudioRunItem::STATUS_PENDING] ?? 0;
        $processing = $byStatus[StudioRunItem::STATUS_PROCESSING] ?? 0;

        $driver = $run->items()->getQuery()->getConnection()->getDriverName();
        $reasons = $total === 0 ? null : $run->items()->execution()->toBase()->selectRaw(implode(', ', array_map(
            static fn (string $bucket) => 'SUM(CASE WHEN ' . StudioRunItem::reasonCondition($driver, $bucket) . " THEN 1 ELSE 0 END) AS {$bucket}",
            StudioReasonCodes::BUCKETS,
        )))->first();

        return [
            'total' => $total > 0 ? $total : (int) ($run->counts['total'] ?? 0),
            'done' => $total - $pending - $processing,
            'pending' => $pending,
            'processing' => $processing,
            'green' => $byGrade[StudioRunItem::GRADE_GREEN] ?? 0,
            'yellow' => $byGrade[StudioRunItem::GRADE_YELLOW] ?? 0,
            'red' => $byGrade[StudioRunItem::GRADE_RED] ?? 0,
            'unchanged' => $byStatus[StudioRunItem::STATUS_UNCHANGED] ?? 0,
            'approved' => $byStatus[StudioRunItem::STATUS_APPROVED] ?? 0,
            'rejected' => $byStatus[StudioRunItem::STATUS_REJECTED] ?? 0,
            'rolled_back' => $byStatus[StudioRunItem::STATUS_ROLLED_BACK] ?? 0,
            'skipped' => $byStatus[StudioRunItem::STATUS_SKIPPED] ?? 0,
            'awaiting_review' => ($byStatus[StudioRunItem::STATUS_GREEN] ?? 0) + ($byStatus[StudioRunItem::STATUS_YELLOW] ?? 0),
            // The 🟡 documents, split: the three add up to `yellow`.
            'reasons' => array_combine(StudioReasonCodes::BUCKETS, array_map(
                static fn (string $bucket) => (int) ($reasons->{$bucket} ?? 0),
                StudioReasonCodes::BUCKETS,
            )),
        ];
    }

    /**
     * Seconds left at the pace so far; null before the first document.
     *
     * @param  array<string, int>  $counts
     */
    public function eta(StudioRun $run, array $counts): ?int
    {
        if ($run->status !== StudioRun::STATUS_RUNNING || $run->started_at === null || $counts['done'] === 0) {
            return null;
        }

        $elapsed = max(1, now()->diffInSeconds($run->started_at, true));
        $remaining = max(0, $counts['total'] - $counts['done']);

        return (int) ceil($remaining * $elapsed / $counts['done']);
    }

    public function refreshCounts(StudioRun $run): void
    {
        $run->forceFill(['counts' => $this->counts($run) + ['finalized' => (bool) ($run->counts['finalized'] ?? false)]])->save();
    }

    /**
     * @param  list<string>|null  $itemIds  only these items (a retry); every execution item when null
     */
    private function dispatchBatch(StudioRun $run, ?array $itemIds = null): void
    {
        $jobs = $run->items()->execution()
            ->when($itemIds !== null, fn ($query) => $query->whereIn('id', $itemIds))
            ->orderBy('created_at')->orderBy('id')->pluck('id')
            ->map(fn ($id) => new ApplyStudioRunItem((string) $id))
            ->all();

        if ($jobs === []) {
            $this->finalize($run->id);

            return;
        }

        $runId = $run->id;

        // Sized for the whole run: enough engines and workers wake at once.
        app(StudioPower::class)->wakeSoon('run', count($jobs));

        $batch = Bus::batch($jobs)
            ->name('studio-run:' . $runId)
            ->onQueue((string) config('studio.queue', 'documents'))
            ->allowFailures()
            ->finally(static function (Batch $batch) use ($runId) {
                app(StudioRunService::class)->finalize($runId);
            })
            ->dispatch();

        StudioRun::query()->whereKey($runId)->update(['batch_id' => $batch->id]);
    }

    /**
     * Up to `$max` documents with the most to change, one of each format first,
     * so a preview shows a tagged PDF, an untagged one and a Word file when
     * the selection has them.
     *
     * @return list<string>
     */
    private function samples(StudioRun $run, int $max): array
    {
        $candidates = $this->scope->documents($run)
            ->orderByDesc('old_name_count')
            ->orderByDesc('has_old_logo')
            ->orderBy('id')
            ->limit(200)
            ->get(['id', 'format', 'tagged']);

        $picked = [];
        foreach ($candidates as $document) {
            $family = $document->format === StudioDocument::FORMAT_PDF ? 'pdf-' . (int) $document->tagged : 'word';
            if (! isset($picked[$family])) {
                $picked[$family] = (string) $document->id;
            }
            if (count($picked) >= $max) {
                break;
            }
        }

        foreach ($candidates as $document) {
            if (count($picked) >= $max) {
                break;
            }
            if (! in_array((string) $document->id, $picked, true)) {
                $picked['extra-' . $document->id] = (string) $document->id;
            }
        }

        return array_values($picked);
    }

    private function assertEditable(StudioRun $run): void
    {
        if ($run->plan_status !== StudioRun::PLAN_READY) {
            throw new HttpException(409, trans('studio.run.plan_not_ready'));
        }

        if (! in_array($run->status, [...StudioRun::EDITABLE_STATUSES, StudioRun::STATUS_PREVIEWING], true)) {
            throw new HttpException(409, trans('studio.run.not_editable'));
        }
    }

    /** Whether the engine writes Arabic; null while its version is unknown (it did not answer). */
    private function writesArabic(): ?bool
    {
        return app(\App\Service\Studio\Engine\DocsEngineClient::class)->writesArabic();
    }

    /** @return array<string, string> */
    private function policies(array $plan): array
    {
        $policies = [];
        foreach (StudioPlan::renameRules($plan, enabledOnly: false) as $rule) {
            $policies[$rule['id']] = $rule['legal_contexts'];
        }

        return $policies;
    }

    private function renameShape(array $plan): string
    {
        return json_encode(array_map(static fn (array $rule) => [
            $rule['find'], $rule['replace'], $rule['extra_variants'], $rule['exceptions'],
            array_map(static fn (array $pattern) => [$pattern['pattern'], ($pattern['decision'] ?? 'ai') === 'keep'], $rule['ambiguous']),
        ], StudioPlan::renameRules($plan, enabledOnly: false)), JSON_UNESCAPED_UNICODE) . json_encode(array_map(
            static fn (array $rule) => [$rule['id'], $rule['enabled'] ?? null, $rule['text'] ?? null, $rule['skip_if_present'] ?? null],
            (array) ($plan['rules'] ?? []),
        ), JSON_UNESCAPED_UNICODE);
    }
}
