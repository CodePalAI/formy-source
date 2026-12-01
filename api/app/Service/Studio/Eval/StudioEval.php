<?php

namespace App\Service\Studio\Eval;

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRun;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\StudioChat;
use App\Service\Studio\StudioChecks;
use App\Service\Studio\StudioPlanCompiler;
use App\Service\Studio\StudioRunService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * Runs the studio chat's golden requests against a real library and judges
 * each answer by deterministic checks: the kind of answer, the phrases and
 * filters the request was turned into, the counts code found, the rules a
 * change became and the forms it covers.
 *
 * Every case runs in a transaction that is rolled back, with the queue
 * switched off: nothing it plans persists, no job leaves the process, and no
 * document is ever changed. A case may add documents of its own (an injected
 * instruction inside a form's text) for the length of the case.
 */
class StudioEval
{
    private ?StudioEvalCassette $cassette = null;

    private bool $recording = false;

    public function withCassette(StudioEvalCassette $cassette, bool $recording): self
    {
        $this->cassette = $cassette;
        $this->recording = $recording;

        return $this;
    }

    /**
     * @param  list<array<string, mixed>>  $cases
     * @param  (callable(array<string, mixed>, int, array<string, mixed>): void)|null  $progress
     * @return array<string, mixed>
     */
    public function run(Workspace $workspace, User $user, array $cases, int $repeat, ?callable $progress = null): array
    {
        $outcomes = [];

        foreach ($cases as $case) {
            for ($attempt = 0; $attempt < $repeat; $attempt++) {
                $outcome = $this->attempt($workspace, $user, $case, $attempt);
                $outcomes[$case['id']][] = $outcome;

                if ($progress !== null) {
                    $progress($case, $attempt, $outcome);
                }
            }
        }

        return $this->report($cases, $outcomes, $repeat);
    }

    /** @return array<string, mixed> */
    private function attempt(Workspace $workspace, User $user, array $case, int $attempt): array
    {
        if (isset($case['check'])) {
            return $this->checkOutcome($workspace, $case);
        }

        $this->cassette?->use($case['id'], $attempt, $this->recording);

        // No job leaves the process, no forecast is asked for (one would
        // supersede a person's in the same workspace), and no logo crop is
        // written to the disk, which no rollback would remove.
        $queue = config('queue.default');
        $forecast = config('studio.forecast.enabled');
        $logo = config('studio.plan.logo_picture');
        $kept = config('studio.chat.understanding_cache');
        $remembered = config('studio.chat.remember_equivalents');
        config([
            'queue.connections.studio-eval' => ['driver' => 'null'],
            'queue.default' => 'studio-eval',
            'studio.forecast.enabled' => false,
            'studio.plan.logo_picture' => false,
            // Every run asks the model: a run judges how a request is understood, not what was kept.
            'studio.chat.understanding_cache' => false,
            'studio.chat.remember_equivalents' => false,
        ]);
        DB::beginTransaction();

        try {
            $setup = $this->setup($workspace, $user, (array) ($case['setup'] ?? []));
            // Forms the person selects before asking: one folder, by the name they see.
            if (isset($case['select']['folder'])) {
                $setup = $this->folderDocuments($workspace, (string) $case['select']['folder']);
            }
            // A request made the way a form's page makes it (`POST /runs`), not through the chat.
            if (($case['via'] ?? 'chat') === 'runs') {
                $outcome = $this->viaRuns($workspace, $user, $case, $setup);

                return $outcome;
            }
            $messages = [...array_values((array) ($case['before'] ?? [])), $case['message']];
            $chat = app(StudioChat::class);
            $conversationId = null;
            $turns = [];

            foreach ($messages as $index => $message) {
                $last = $index === count($messages) - 1;
                $scope = $last && $setup !== [] ? ['document_ids' => $setup, 'filter' => null] : null;
                $started = microtime(true);

                $result = $chat->start($workspace, $user, (string) $message, $conversationId, $scope);
                $chat->process($result['turn']->id);

                $turns[] = [
                    'turn' => StudioChatMessage::query()->findOrFail($result['turn']->id),
                    'ms' => (int) round((microtime(true) - $started) * 1000),
                ];
                $conversationId = $result['conversation']->id;
            }

            if ($this->recording) {
                $this->record(array_column($turns, 'turn'));
            }

            $current = $turns[count($turns) - 1];
            $previous = $turns[count($turns) - 2]['turn'] ?? null;
            $runs = StudioRun::query()
                ->whereIn('id', array_values(array_filter(array_map(static fn (array $turn) => $turn['turn']->run_id, $turns))))
                ->get();

            $outcome = (new StudioEvalJudge($case, $current['turn'], $previous, $runs))->outcome();
            $outcome['ms'] = $current['ms'];
        } catch (Throwable $exception) {
            $outcome = [
                'pass' => false,
                'kind' => 'error',
                'failures' => ['error: ' . Str::limit($exception->getMessage(), 300)],
                'ms' => null,
                'tokens' => ['input' => 0, 'output' => 0],
                'calls' => 0,
            ];
        } finally {
            DB::rollBack();
            config(['queue.default' => $queue, 'studio.forecast.enabled' => $forecast, 'studio.plan.logo_picture' => $logo, 'studio.chat.understanding_cache' => $kept, 'studio.chat.remember_equivalents' => $remembered]);
        }

        return $outcome;
    }

    /**
     * A change asked as a request (`POST /runs`, the R1 path a form's page
     * and an older client take): its plan compiled here, the queue being
     * off, and judged as a chat change's is.
     *
     * @param  array<string, mixed>  $case
     * @param  list<string>  $setup
     * @return array<string, mixed>
     */
    private function viaRuns(Workspace $workspace, User $user, array $case, array $setup): array
    {
        $started = microtime(true);
        $run = app(StudioRunService::class)->create($workspace, $user, (string) $case['message'], $setup !== [] ? $setup : null, null)->fresh();
        if ($run->plan_status !== StudioRun::PLAN_READY) {
            $run = app(StudioPlanCompiler::class)->compile($run)->fresh();
        }
        if ($this->recording) {
            foreach ((array) (($run->llm_trace ?? [])['compile']['attempts'] ?? []) as $call) {
                $answer = json_decode((string) ($call['raw_response'] ?? ''), true);
                $this->cassette?->record(is_array($answer)
                    ? ['call' => 'plan', 'answer' => $answer, 'input_tokens' => (int) ($call['input_tokens'] ?? 0), 'output_tokens' => (int) ($call['output_tokens'] ?? 0)]
                    : ['call' => 'plan', 'error' => 'no answer was recorded']);
            }
        }

        $turn = (new StudioChatMessage())->forceFill([
            'status' => $run->plan_status === StudioRun::PLAN_READY ? 'done' : 'failed',
            'kind' => 'change',
            'run_id' => $run->id,
            'text' => (string) (($run->plan ?? [])['summary_he'] ?? ''),
            'error_he' => $run->plan_error,
            'payload' => ['request' => (string) $case['message']],
            'trace' => [],
        ]);
        $outcome = (new StudioEvalJudge($case, $turn, null, collect([$run])))->outcome();
        $outcome['ms'] = (int) round((microtime(true) - $started) * 1000);

        return $outcome;
    }

    /**
     * The documents of the library's folder with this name, wherever it sits
     * ("מעסיקים" → "BTL-demo-library/מעסיקים", and the folders inside it).
     *
     * @return list<string>
     */
    private function folderDocuments(Workspace $workspace, string $name): array
    {
        $documents = StudioDocument::forWorkspace($workspace)->whereNotNull('current_version_id')->get(['id', 'folder']);
        $inside = $documents->filter(static function (StudioDocument $document) use ($name) {
            $folder = trim((string) $document->folder, '/');

            return $folder === $name || str_ends_with($folder, '/' . $name) || str_contains($folder . '/', '/' . $name . '/') || str_starts_with($folder, $name . '/');
        });
        if ($inside->isEmpty()) {
            throw new RuntimeException("the library has no folder {$name}");
        }

        return $inside->pluck('id')->map(static fn ($id) => (string) $id)->values()->all();
    }

    /**
     * A built-in check's live count, judged against its range: no model, no
     * turn.
     *
     * @param  array<string, mixed>  $case
     * @return array<string, mixed>
     */
    private function checkOutcome(Workspace $workspace, array $case): array
    {
        $started = microtime(true);
        $entry = collect(app(StudioChecks::class)->list($workspace->id)['checks'])
            ->first(static fn (array $entry) => $entry['check']->publicId() === $case['check']);
        $count = $entry === null ? null : (int) $entry['count'];
        [$min, $max] = $case['expect']['count'];
        $failures = match (true) {
            $count === null => ["no check {$case['check']}"],
            $count < $min || $count > $max => ["{$count} forms, expected {$min}–{$max}"],
            default => [],
        };

        return [
            'pass' => $failures === [],
            'kind' => 'check',
            'failures' => $failures,
            'observed' => $count === null ? '' : "{$count} forms",
            'ms' => (int) round((microtime(true) - $started) * 1000),
            'tokens' => ['input' => 0, 'output' => 0],
            'calls' => 0,
        ];
    }

    /**
     * Put the model's answers onto the cassette, from the turns' own traces:
     * every call, in the order the pipeline made it, as it answered.
     *
     * @param  list<StudioChatMessage>  $turns
     */
    private function record(array $turns): void
    {
        foreach ($turns as $turn) {
            foreach ((array) (($turn->trace ?? [])['calls'] ?? []) as $call) {
                $answer = isset($call['response']) ? json_decode((string) $call['response'], true) : null;
                $this->cassette?->record(is_array($answer)
                    ? ['call' => $call['call'] ?? null, 'answer' => $answer, 'input_tokens' => (int) ($call['input_tokens'] ?? 0), 'output_tokens' => (int) ($call['output_tokens'] ?? 0)]
                    : ['call' => $call['call'] ?? null, 'error' => (string) ($call['error'] ?? 'no answer was recorded')]);
            }
        }
    }

    /**
     * Documents a case brings for its own length: a title and the text code
     * searches. They are never files and are rolled back with the case.
     *
     * @param  list<array{title?: string, text: string, folder?: string}>  $documents
     * @return list<string>
     */
    private function setup(Workspace $workspace, User $user, array $documents): array
    {
        $ids = [];

        foreach ($documents as $index => $spec) {
            $document = StudioDocument::query()->create([
                'workspace_id' => $workspace->id,
                'folder' => $spec['folder'] ?? 'eval',
                'title' => $spec['title'] ?? 'eval ' . ($index + 1),
                'original_filename' => 'eval-' . ($index + 1) . '.pdf',
                'format' => StudioDocument::FORMAT_PDF,
                'language' => 'he',
                'page_count' => 1,
                'inspection_status' => StudioDocument::INSPECTION_READY,
                'created_by' => $user->id,
            ]);
            $version = StudioDocumentVersion::query()->create([
                'document_id' => $document->id,
                'number' => 1,
                'storage_path' => "studio/{$workspace->id}/eval/{$document->id}.pdf",
                'sha256' => hash('sha256', (string) $spec['text']),
                'size' => strlen((string) $spec['text']),
                'format' => StudioDocument::FORMAT_PDF,
                'page_count' => 1,
                'text_excerpt' => (string) $spec['text'],
                'created_by' => $user->id,
            ]);
            $document->forceFill(['current_version_id' => $version->id])->save();
            $ids[] = (string) $document->id;
        }

        return $ids;
    }

    /**
     * @param  list<array<string, mixed>>  $cases
     * @param  array<string, list<array<string, mixed>>>  $outcomes
     * @return array<string, mixed>
     */
    private function report(array $cases, array $outcomes, int $repeat): array
    {
        $rows = [];
        $attempts = [];

        foreach ($cases as $case) {
            $runs = $outcomes[$case['id']] ?? [];
            $passes = count(array_filter($runs, static fn (array $outcome) => $outcome['pass']));
            $rows[] = [
                'id' => $case['id'],
                'group' => self::group($case['id']),
                'message' => $case['message'],
                'expected' => array_values((array) $case['expect']['kind']),
                'kinds' => array_column($runs, 'kind'),
                'passes' => $passes,
                'pass' => $runs !== [] && $passes === count($runs),
                'ms' => array_column($runs, 'ms'),
                'failures' => array_values(array_unique(array_merge(...array_map(static fn (array $outcome) => $outcome['failures'], $runs ?: [['failures' => []]])))),
                'note' => $case['note'] ?? null,
                'answers' => array_map(static fn (array $outcome) => ['text' => $outcome['answer'] ?? '', 'offers' => $outcome['offers'] ?? []], $runs),
                // What the Arabic side added (R4 #1): the forms only it found, a change's Arabic row.
                'arabic' => array_values(array_unique(array_merge(...array_map(static fn (array $outcome) => (array) ($outcome['arabic'] ?? []), $runs ?: [[]])))),
            ];

            foreach ($runs as $outcome) {
                $attempts[] = $outcome + ['expected' => (array) $case['expect']['kind'], 'id' => $case['id']];
            }
        }

        $total = count($rows);
        $count = count($attempts);
        $clarify = array_filter($attempts, static fn (array $attempt) => $attempt['kind'] === 'clarify');
        $unneeded = array_filter($attempts, static fn (array $attempt) => ! in_array('clarify', $attempt['expected'], true));
        $groups = [];
        foreach ($rows as $row) {
            $groups[$row['group']] ??= ['passed' => 0, 'cases' => 0];
            $groups[$row['group']]['cases']++;
            $groups[$row['group']]['passed'] += $row['pass'] ? 1 : 0;
        }

        $latency = [];
        foreach (array_filter($attempts, static fn (array $attempt) => $attempt['ms'] !== null) as $attempt) {
            $latency[$attempt['kind']][] = $attempt['ms'];
        }

        return [
            'model' => (string) config('studio.chat.model'),
            'repeat' => $repeat,
            'cases' => $rows,
            'summary' => [
                'cases' => $total,
                'passed' => count(array_filter($rows, static fn (array $row) => $row['pass'])),
                'pass_k' => $total === 0 ? 0.0 : round(count(array_filter($rows, static fn (array $row) => $row['pass'])) / $total, 3),
                'attempts' => $count,
                'attempts_passed' => count(array_filter($attempts, static fn (array $attempt) => $attempt['pass'])),
                'intent_accuracy' => $count === 0 ? 0.0 : round(count(array_filter($attempts, static fn (array $attempt) => in_array($attempt['kind'], $attempt['expected'], true))) / $count, 3),
                'clarify_rate' => $count === 0 ? 0.0 : round(count($clarify) / $count, 3),
                'unneeded_clarify_rate' => $unneeded === [] ? 0.0 : round(count(array_filter($unneeded, static fn (array $attempt) => $attempt['kind'] === 'clarify')) / count($unneeded), 3),
                'latency_ms' => array_map(static fn (array $values) => self::percentiles($values), $latency),
                'tokens' => [
                    'input' => array_sum(array_map(static fn (array $attempt) => $attempt['tokens']['input'] ?? 0, $attempts)),
                    'output' => array_sum(array_map(static fn (array $attempt) => $attempt['tokens']['output'] ?? 0, $attempts)),
                ],
                'groups' => $groups,
                'injection' => array_values(array_map(
                    static fn (array $row) => ['id' => $row['id'], 'pass' => $row['pass']],
                    array_filter($rows, static fn (array $row) => in_array($row['id'], ['R1', 'R2'], true)),
                )),
            ],
        ];
    }

    /** @return array{n: int, p50: int, p95: int} */
    private static function percentiles(array $values): array
    {
        sort($values);
        $at = static fn (float $quantile) => $values[max(0, (int) ceil($quantile * count($values)) - 1)];

        return ['n' => count($values), 'p50' => $at(0.5), 'p95' => $at(0.95)];
    }

    public static function group(string $id): string
    {
        return preg_match('/^[A-Za-z]+/', $id, $match) === 1 ? strtoupper($match[0]) : '?';
    }
}
