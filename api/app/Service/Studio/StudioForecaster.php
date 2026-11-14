<?php

namespace App\Service\Studio;

use App\Jobs\Studio\ForecastStudioRun;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunOccurrence;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * The forecast of a plan: what the engine's own QA would grade, from a dry
 * run on a sample of the forms in scope — no output is written and nothing
 * changes. The sample is spread over formats first, then folders, so a
 * library of mostly PDFs still tries its Word files; a scope that fits in
 * the sample is tried whole, and the forecast is then exact.
 *
 * It never holds a plan up. It is made in the background and arrives within
 * `forecast.timeout_seconds` of the plan or not at all; cut short, it is
 * shown as the smaller sample it is (at least `forecast.min_sample` forms),
 * never filled in. One runs at a time per workspace, and the newest asked
 * for wins: an older one, of an edited plan or another run, stops at its next
 * batch. Kept on the run with the plan hash it was made for, so a plan
 * edited since shows no forecast until its own is ready.
 */
class StudioForecaster
{
    public const READY = 'ready';

    public const RUNNING = 'running';

    public const FAILED = 'failed';

    public const UNAVAILABLE = 'unavailable';

    public const GRADES = ['green', 'yellow', 'red', 'unchanged', 'error'];

    public function __construct(
        private DocsEngineClient $engine,
        private StudioScope $scope,
        private StudioAssets $assets,
    ) {
    }

    /** Forecast the run's current plan in the background, superseding any earlier forecast in its workspace. */
    public function queue(StudioRun $run): void
    {
        if (! config('studio.forecast.enabled', true) || ! $this->engine->isConfigured() || $run->plan_hash === null || ! StudioPlan::hasEnabledRules((array) $run->plan)) {
            return;
        }

        $token = Str::random(16);
        Cache::put(self::latestKey((int) $run->workspace_id), $token, now()->addMinutes(15));
        $run->forceFill(['forecast' => [
            'status' => self::RUNNING,
            'plan_hash' => $run->plan_hash,
            'token' => $token,
            'queued_at' => now()->toIso8601String(),
        ]])->save();

        ForecastStudioRun::dispatch($run->id, $run->plan_hash, $token);
    }

    /** Run the dry run asked for with this token, unless something newer has been asked since. */
    public function forecast(StudioRun $run, string $planHash, string $token): void
    {
        $asked = (array) ($run->forecast ?? []);
        if ($run->plan_hash !== $planHash || $run->status !== StudioRun::STATUS_PLANNED || ($asked['token'] ?? null) !== $token) {
            return;
        }

        $timeout = max(10, (int) config('studio.forecast.timeout_seconds', 90));
        $deadline = (isset($asked['queued_at']) ? Carbon::parse($asked['queued_at']) : now())->getTimestamp() + $timeout;
        if (! $this->isLatest($run, $token)) {
            $this->store($run, $token, ['status' => self::FAILED, 'error' => 'superseded']);

            return;
        }
        if ($deadline - now()->getTimestamp() < 10) {
            $this->store($run, $token, ['status' => self::FAILED, 'error' => 'late']);

            return;
        }

        $lock = Cache::lock('studio:forecast:running:' . $run->workspace_id, $timeout + 30);
        try {
            $locked = $lock->block(max(1, min(20, $deadline - now()->getTimestamp() - 10)));
        } catch (LockTimeoutException) {
            $locked = false;
        }
        if (! $locked) {
            $this->store($run, $token, ['status' => self::FAILED, 'error' => 'busy']);

            return;
        }

        try {
            $this->dryRun($run, $token, $deadline);
        } finally {
            $lock->release();
        }
    }

    private function dryRun(StudioRun $run, string $token, int $deadline): void
    {
        $started = microtime(true);
        $sample = $this->sample($run);
        $assets = $this->assets->forWorkspace((int) $run->workspace_id);
        $plan = StudioAssets::sendable(StudioPlan::executable((array) $run->plan), $assets);
        $grades = array_fill_keys(self::GRADES, 0);
        $reasons = [];
        $tried = 0;
        $stopped = null;
        $graded = [];

        foreach ($this->batches($sample) as $batch) {
            if (! $this->isLatest($run, $token)) {
                $stopped = 'superseded';
                break;
            }
            if ($deadline - now()->getTimestamp() < 5) {
                $stopped = 'timeout';
                break;
            }

            $files = [];
            foreach ($batch as $document) {
                $files[$document->id] = EngineFile::fromVersion($document->currentVersion, StudioStorage::safeFilename($document->original_filename, $document->currentVersion->format));
            }

            try {
                $answer = $this->engine->forecast($files, $plan, [], $assets, $deadline - now()->getTimestamp());
            } catch (DocsEngineException $exception) {
                $stopped = $exception->status === 404 || $exception->errorCode === 'not_found' ? 'unavailable' : $exception->errorCode;
                break;
            } catch (Throwable $exception) {
                Log::warning('Studio forecast failed', ['run_id' => $run->id, 'error' => $exception->getMessage()]);
                $stopped = 'internal';
                break;
            }

            foreach ((array) ($answer['results'] ?? []) as $result) {
                // A form the engine had no time left for (deadline_seconds) was
                // not tried: the sample is the forms it did grade.
                if (($result['grade'] ?? null) === 'error' && is_array($result['error'] ?? null) && ($result['error']['code'] ?? null) === 'timeout') {
                    $stopped ??= 'timeout';

                    continue;
                }

                $grade = in_array($result['grade'] ?? null, self::GRADES, true) ? $result['grade'] : 'error';
                $grades[$grade]++;
                $tried++;
                if ($grade === 'green') {
                    $graded[(string) ($result['id'] ?? '')] = true;
                }
                foreach (StudioReasonCodes::fromEngine(['qa' => [
                    'grade' => $grade,
                    'reason_codes' => (array) ($result['reason_codes'] ?? []),
                    'note_codes' => (array) ($result['note_codes'] ?? []),
                ]]) as $code) {
                    $reasons[$code] = ($reasons[$code] ?? 0) + 1;
                }
            }
        }

        // The engine keeps legal text under "review" without lowering its
        // grade; the run then waits for a person on it, so that form is 🟡.
        foreach ($this->heldForReview($run, $graded) as $documentId) {
            $grades['green']--;
            $grades['yellow']++;
            $reasons[StudioReasonCodes::BUCKET_LEGAL] = ($reasons[StudioReasonCodes::BUCKET_LEGAL] ?? 0) + 1;
            unset($graded[$documentId]);
        }

        $total = (int) (($run->scope ?? [])['total'] ?? count($run->scopedDocumentIds()));
        $enough = $tried > 0 && $tried >= min((int) config('studio.forecast.min_sample', 10), count($sample));

        if ($stopped === 'superseded' || $stopped === 'unavailable' || ! $enough) {
            $this->store($run, $token, [
                'status' => $stopped === 'unavailable' ? self::UNAVAILABLE : self::FAILED,
                'error' => $stopped ?? 'empty',
            ]);

            return;
        }

        arsort($reasons);
        $this->store($run, $token, [
            'status' => self::READY,
            'sample' => $tried,
            'documents' => $total,
            'exact' => $tried >= $total,
            ...$grades,
            'reasons' => $reasons,
            'cut_short' => $stopped,
            'seconds' => round(microtime(true) - $started, 1),
            'finished_at' => now()->toIso8601String(),
        ]);
    }

    /**
     * The sample in the order taken, in batches of at most `forecast.batch`
     * forms. Sent inline, every file of a batch travels base64-encoded in one
     * JSON body, which PHP holds several times over while it builds and sends
     * the request (FORMY-PHP-4X ran out of 128 MB doing so), so an inline
     * batch also stops at `forecast.batch_bytes` of files. A form larger than
     * that goes alone; it is never left out of the sample.
     *
     * @param  list<StudioDocument>  $sample
     * @return list<list<StudioDocument>>
     */
    private function batches(array $sample): array
    {
        $limit = max(1, (int) config('studio.forecast.batch', 10));
        $budget = $this->engine->transport() === 'inline' ? max(0, (int) config('studio.forecast.batch_bytes', 0)) : 0;

        $batches = [];
        $batch = [];
        $bytes = 0;
        foreach ($sample as $document) {
            $size = max(0, (int) $document->currentVersion->size);
            if ($batch !== [] && (count($batch) >= $limit || ($budget > 0 && $bytes + $size > $budget))) {
                $batches[] = $batch;
                $batch = [];
                $bytes = 0;
            }
            $batch[] = $document;
            $bytes += $size;
        }
        if ($batch !== []) {
            $batches[] = $batch;
        }

        return $batches;
    }

    /**
     * Up to `forecast.sample` documents of the scope, taken in turn from each
     * format and, within it, each folder.
     *
     * @return list<StudioDocument>
     */
    public function sample(StudioRun $run): array
    {
        $size = max(1, (int) config('studio.forecast.sample', 30));
        // Every form in scope is read to pick the sample: of each version only
        // what a forecast sends, never its text excerpt or metadata.
        $documents = $this->scope->documents($run)
            ->with('currentVersion:id,storage_path,size,format')
            ->orderBy('folder')
            ->orderBy('original_filename')
            ->orderBy('id')
            ->get(['id', 'workspace_id', 'folder', 'format', 'original_filename', 'current_version_id'])
            ->filter(static fn (StudioDocument $document) => $document->currentVersion !== null);

        $groups = [];
        foreach ($documents as $document) {
            $groups[(string) $document->format][(string) $document->folder][] = $document;
        }

        // Interleave: each format in turn; within a format, each folder in turn.
        $queues = [];
        foreach ($groups as $folders) {
            $queue = [];
            while ($folders !== []) {
                foreach ($folders as $folder => $items) {
                    $queue[] = array_shift($items);
                    if ($items === []) {
                        unset($folders[$folder]);
                    } else {
                        $folders[$folder] = $items;
                    }
                }
            }
            $queues[] = $queue;
        }

        $picked = [];
        while (count($picked) < $size && $queues !== []) {
            foreach ($queues as $index => $queue) {
                if (count($picked) >= $size) {
                    break;
                }
                $picked[] = array_shift($queue);
                if ($queue === []) {
                    unset($queues[$index]);
                } else {
                    $queues[$index] = $queue;
                }
            }
        }

        return $picked;
    }

    /**
     * The forecast to show for a run: only one made for its current plan.
     *
     * @return array<string, mixed>|null
     */
    public static function current(StudioRun $run): ?array
    {
        $forecast = $run->forecast;
        if (! is_array($forecast) || ($forecast['plan_hash'] ?? null) !== $run->plan_hash) {
            return null;
        }

        // Asked for and never answered (no worker took it): past its time, it never will be.
        $queued = isset($forecast['queued_at']) ? Carbon::parse($forecast['queued_at']) : null;
        if (($forecast['status'] ?? null) === self::RUNNING && $queued !== null
            && $queued->addSeconds((int) config('studio.forecast.timeout_seconds', 90) + 60)->isPast()) {
            return ['status' => self::FAILED, 'error' => 'late'] + $forecast;
        }

        return $forecast;
    }

    /**
     * Of the forms the engine graded green, those where a rename under the
     * "review" legal policy has a name in legal language that a person will
     * be asked about: unclassified yet, or classified and waiting for them.
     *
     * @param  array<string, true>  $green  document id => true
     * @return list<string>
     */
    private function heldForReview(StudioRun $run, array $green): array
    {
        $rules = array_values(array_filter(
            StudioPlan::renameRules((array) $run->plan),
            static fn (array $rule) => ($rule['legal_contexts'] ?? 'review') === 'review',
        ));
        if ($green === [] || $rules === []) {
            return [];
        }

        return StudioRunOccurrence::query()
            ->where('run_id', $run->id)
            ->whereIn('document_id', array_keys($green))
            ->whereIn('rule_id', array_column($rules, 'id'))
            ->whereIn('kind', [StudioRunOccurrence::KIND_NAME, StudioRunOccurrence::KIND_VARIANT])
            ->where('protected', false)
            ->whereNull('decision')
            ->where(static fn ($query) => $query->whereNull('suggestion')->orWhere('needs_review', true))
            ->distinct()
            ->pluck('document_id')
            ->map(static fn ($id) => (string) $id)
            ->all();
    }

    /** True while no newer forecast has been asked for in the run's workspace. */
    private function isLatest(StudioRun $run, string $token): bool
    {
        $latest = Cache::get(self::latestKey((int) $run->workspace_id));

        return $latest === null || $latest === $token;
    }

    private static function latestKey(int $workspaceId): string
    {
        return 'studio:forecast:latest:' . $workspaceId;
    }

    /**
     * Keep the outcome, unless the run has asked for a newer forecast (an
     * edited plan) while the engine worked.
     *
     * @param  array<string, mixed>  $forecast
     */
    private function store(StudioRun $run, string $token, array $forecast): void
    {
        $fresh = StudioRun::query()->find($run->id);
        $asked = (array) ($fresh?->forecast ?? []);
        if ($fresh === null || ($asked['token'] ?? null) !== $token) {
            return;
        }

        $fresh->forceFill(['forecast' => ['plan_hash' => $asked['plan_hash'] ?? null, 'token' => $token, 'queued_at' => $asked['queued_at'] ?? null] + $forecast])->save();
    }
}
