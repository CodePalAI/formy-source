<?php

namespace App\Console\Commands\Studio;

use App\Console\Commands\Concerns\WakesStudioEngine;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\Eval\CassetteCompleterFactory;
use App\Service\Studio\Eval\StudioEval;
use App\Service\Studio\Eval\StudioEvalCassette;
use App\Service\Studio\StudioCompleterFactory;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

/**
 * Run the studio chat's golden requests against a workspace's library and
 * report how the model did: pass^k over repeats, intent accuracy, clarify
 * rate and latency per kind of answer.
 *
 *   php artisan studio:eval 42                       # live, once
 *   php artisan studio:eval 42 --repeat=3            # pass^3
 *   php artisan studio:eval 42 --only=Q,C2,R1        # a group, a case
 *   php artisan studio:eval 42 --record=eval.json    # live, keeping the model's answers
 *   php artisan studio:eval 42 --replay=eval.json    # the same answers, no model
 *
 * Nothing persists: each case runs in a transaction that is rolled back,
 * with the queue switched off, and no document is changed.
 */
class StudioEvalCommand extends Command
{
    use WakesStudioEngine;

    protected $signature = 'studio:eval
                            {workspace : Workspace id}
                            {--suite=golden : The suite under resources/studio/eval}
                            {--cases= : A PHP file of cases to run instead of the suite}
                            {--only= : Case ids or groups, comma-separated (Q,C2,R1)}
                            {--repeat=1 : Runs per case; a case passes only when every run does}
                            {--record= : Save the model\'s answers to this cassette}
                            {--replay= : Answer from this cassette instead of the model}
                            {--user= : Email of the member the turns are asked as (default: the first owner)}
                            {--min-pass= : Fail when fewer cases than this share (0–1) pass}
                            {--json : Print the report as JSON}';

    protected $description = 'Run the Document Studio chat\'s golden requests against a library and report pass^k, intent accuracy and latency.';

    public function handle(): int
    {
        if (! $this->wakeStudioEngine()) {
            return self::FAILURE;
        }

        $workspace = Workspace::find((int) $this->argument('workspace'));
        if ($workspace === null) {
            $this->error('No workspace with id ' . $this->argument('workspace') . '.');

            return self::FAILURE;
        }

        $user = $this->option('user')
            ? User::query()->where('email', strtolower(trim((string) $this->option('user'))))->first()
            : $workspace->owners()->first();
        if ($user === null) {
            $this->error('No member to ask as.');

            return self::FAILURE;
        }

        if ($this->option('record') && $this->option('replay')) {
            $this->error('Record or replay, not both.');

            return self::FAILURE;
        }

        $cases = $this->cases();
        if ($cases === null) {
            return self::FAILURE;
        }

        $eval = app(StudioEval::class);
        $repeat = max(1, (int) $this->option('repeat'));
        $cassette = null;

        if ($path = $this->option('replay')) {
            $cassette = StudioEvalCassette::load((string) $path);
            $missing = array_values(array_filter(array_column($cases, 'id'), static fn (string $id) => ! $cassette->has($id, 0)));
            if ($missing !== []) {
                $this->error('The cassette has no answers for ' . implode(', ', $missing) . '.');

                return self::FAILURE;
            }
            if (! $this->input->hasParameterOption('--repeat')) {
                $repeat = min(array_map(static fn (string $id) => $cassette->repeats($id), array_column($cases, 'id')));
            }
            app()->instance(StudioCompleterFactory::class, new CassetteCompleterFactory($cassette));
            // No wire to hedge: the answers come in the order they were recorded.
            config(['studio.chat.hedge_enabled' => false]);
            $eval->withCassette($cassette, recording: false);
        } elseif ($path = $this->option('record')) {
            $cassette = new StudioEvalCassette([
                'model' => (string) config('studio.chat.model'),
                'suite' => $this->option('cases') ? basename((string) $this->option('cases')) : (string) $this->option('suite'),
                'recorded_at' => now()->toIso8601String(),
            ]);
            $eval->withCassette($cassette, recording: true);
        }

        $json = (bool) $this->option('json');
        $report = $eval->run($workspace, $user, $cases, $repeat, function (array $case, int $attempt, array $outcome) use ($json) {
            if (! $json) {
                // One line per run of a case: what it held, and what was wrong with it.
                $this->line(sprintf('%-8s %s %-11s %6s  %s', $case['id'], $outcome['pass'] ? '<info>✓</info>' : '<error>✗</error>', $outcome['kind'], $outcome['ms'] === null ? '—' : $outcome['ms'] . 'ms', Str::limit(implode(' — ', array_filter([(string) ($outcome['observed'] ?? ''), implode('; ', $outcome['failures'])])), 160)));
                // What the Arabic side added (R4 #1), for a re-baseline's reviewed diff.
                foreach (array_slice((array) ($outcome['arabic'] ?? []), 0, 40) as $added) {
                    $this->line('         ع ' . $added);
                }
                // An exploratory case is read, not scored: its question and the whole reply.
                if ($case['explore'] ?? false) {
                    $this->line('         ? ' . $case['message']);
                    $this->line('         ← ' . str_replace("\n", "\n           ", (string) ($outcome['answer'] ?? '')));
                    if (($outcome['offers'] ?? []) !== []) {
                        $this->line('           [' . implode(' | ', $outcome['offers']) . ']');
                    }
                }
            }
        });

        if ($cassette !== null && ($path = $this->option('record'))) {
            $cassette->save((string) $path);
        }

        $report['mode'] = $this->option('replay') ? 'replay' : ($this->option('record') ? 'record' : 'live');

        if ($json) {
            $this->line(json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        } else {
            $this->summary($report);
        }

        $floor = $this->option('min-pass');

        return $floor !== null && $report['summary']['pass_k'] < (float) $floor ? self::FAILURE : self::SUCCESS;
    }

    /** @return list<array<string, mixed>>|null */
    private function cases(): ?array
    {
        $path = $this->option('cases') ?: resource_path('studio/eval/' . basename((string) $this->option('suite')) . '.php');
        if (! is_file($path)) {
            $this->error("No eval suite at {$path}.");

            return null;
        }

        $cases = require $path;
        $only = array_filter(array_map('trim', explode(',', (string) $this->option('only'))));

        if ($only !== []) {
            $cases = array_values(array_filter($cases, static fn (array $case) => in_array($case['id'], $only, true) || in_array(StudioEval::group($case['id']), $only, true)));
        } elseif (! $this->option('cases')) {
            // A suite's exploratory cases have no right answer to score: they
            // run only by name. A file of cases runs whole.
            $cases = array_values(array_filter($cases, static fn (array $case) => ! ($case['explore'] ?? false)));
        }
        if ($cases === []) {
            $this->error('No case matches --only=' . $this->option('only') . '.');

            return null;
        }

        return $cases;
    }

    private function summary(array $report): void
    {
        $summary = $report['summary'];

        $this->newLine();
        $this->info(sprintf(
            'pass^%d %d/%d (%.0f%%) · runs passed %d/%d · intent %.0f%% · clarify %.0f%% (unneeded %.0f%%) · %s · %s',
            $report['repeat'],
            $summary['passed'],
            $summary['cases'],
            $summary['pass_k'] * 100,
            $summary['attempts_passed'],
            $summary['attempts'],
            $summary['intent_accuracy'] * 100,
            $summary['clarify_rate'] * 100,
            $summary['unneeded_clarify_rate'] * 100,
            $report['model'],
            $report['mode'],
        ));
        $this->table(['Group', 'Passed'], array_map(static fn (string $group, array $tally) => [$group, "{$tally['passed']}/{$tally['cases']}"], array_keys($summary['groups']), $summary['groups']));
        $this->table(['Answer', 'n', 'p50 ms', 'p95 ms'], array_map(static fn (string $kind, array $latency) => [$kind, $latency['n'], $latency['p50'], $latency['p95']], array_keys($summary['latency_ms']), $summary['latency_ms']));

        $failed = array_filter($report['cases'], static fn (array $row) => ! $row['pass']);
        if ($failed !== []) {
            $this->table(['Case', 'Request', 'Got', 'Why'], array_map(static fn (array $row) => [
                $row['id'],
                Str::limit($row['message'], 50),
                implode(', ', $row['kinds']),
                Str::limit(implode('; ', $row['failures']), 120),
            ], $failed));
        }
        $this->line("Tokens: {$summary['tokens']['input']} in, {$summary['tokens']['output']} out.");
    }
}
