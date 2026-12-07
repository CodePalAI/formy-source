<?php

namespace App\Console\Commands\Review;

use App\Console\Commands\Concerns\WakesStudioEngine;
use App\Service\Review\Eval\ReviewEvalScorer;
use App\Service\Review\Model\CassetteReviewModel;
use App\Service\Review\Model\OpenAiReviewModel;
use App\Service\Review\ReviewFailure;
use App\Service\Review\ReviewPipeline;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Console\Command;

/**
 * Runs the proposal checker over a folder of PDFs and grades it against a
 * golden expectation file.
 *
 *   php artisan review:eval ~/samples --expect=expectations.json            (replay what is recorded, record the rest)
 *   php artisan review:eval ~/samples --expect=expectations.json --record   (ask the model again)
 *   php artisan review:eval ~/samples --expect=expectations.json --replay   (never call the model)
 *   php artisan review:eval ~/samples --only=menora_invalid --generic       (no per-form overlays)
 *
 * Model answers are recorded next to the samples (`.review-cassettes/`, one
 * file per document): they quote people's details, so they never belong in
 * the repository. `--parallel=N` records N documents at a time in separate
 * processes, then grades them all from the recordings.
 * Prints per document: recall of required findings, box hit rate,
 * precision, the verdict, cost and latency; `--out` writes every answer.
 */
class ReviewEvalCommand extends Command
{
    use WakesStudioEngine;

    protected $signature = 'review:eval
                            {dir : Folder of proposal PDFs}
                            {--expect= : Golden expectations JSON (default: <dir>/expectations.json)}
                            {--only=* : Only these documents (file name with or without .pdf)}
                            {--record : Ask the model for every answer and record it}
                            {--replay : Answer only from the recording}
                            {--generic : Disable every per-form overlay}
                            {--no-verify : Skip the zoomed verification}
                            {--cassettes= : Recordings folder (default: <dir>/.review-cassettes)}
                            {--out= : Folder to write each document\'s full answer to}
                            {--parallel=1 : Documents to run at the same time (separate processes)}';

    protected $description = 'Grade the proposal checker against golden expectations (recall, boxes, verdicts, cost, latency).';

    public function handle(ReviewPipeline $pipeline): int
    {
        if (! $this->wakeStudioEngine()) {
            return self::FAILURE;
        }

        $dir = rtrim((string) $this->argument('dir'), '/');
        if (! is_dir($dir)) {
            $this->error("No such folder: {$dir}");

            return self::FAILURE;
        }
        $expectPath = (string) ($this->option('expect') ?: $dir . '/expectations.json');
        if (! str_starts_with($expectPath, '/')) {
            $expectPath = $dir . '/' . $expectPath;
        }
        $expectations = is_file($expectPath) ? (array) (json_decode((string) file_get_contents($expectPath), true)['documents'] ?? []) : [];

        $generic = (bool) $this->option('generic');
        $mode = $this->option('replay') ? 'replay' : ($this->option('record') ? 'record' : 'auto');
        $cassettes = rtrim((string) ($this->option('cassettes') ?: $dir . '/.review-cassettes'), '/');

        $only = array_map(static fn ($name) => preg_replace('/\.pdf$/i', '', (string) $name), (array) $this->option('only'));
        $files = array_values(array_filter(glob($dir . '/*.pdf') ?: [], static fn ($path) => $only === [] || in_array(basename($path, '.pdf'), $only, true)));
        sort($files);
        if ($files === []) {
            $this->error('No PDF to review.');

            return self::FAILURE;
        }
        $out = $this->option('out') ? rtrim((string) $this->option('out'), '/') : null;
        if ($out !== null && ! is_dir($out)) {
            mkdir($out, 0700, true);
        }

        $parallel = max(1, (int) $this->option('parallel'));
        if ($parallel > 1 && $mode !== 'replay' && count($files) > 1) {
            $this->recordInParallel($dir, $files, $parallel);
            $mode = 'replay';
        }

        $hits = $misses = 0;
        $rows = [];
        $totals = ['required' => 0, 'hit' => 0, 'found' => 0, 'expected_found' => 0, 'expected_hit' => 0, 'valid_blocking' => 0, 'cost' => 0.0, 'seconds' => [], 'verdicts_ok' => 0, 'docs' => 0];
        foreach ($files as $path) {
            $name = basename($path);
            $this->line("<comment>{$name}</comment> …");
            $model = new CassetteReviewModel(
                $cassettes . '/' . basename($name, '.pdf') . ($generic ? '.generic' : '') . '.json',
                $mode,
                $mode === 'replay' ? null : new OpenAiReviewModel(),
            );
            $started = microtime(true);
            try {
                $result = $pipeline->run(EngineFile::fromContents($name, (string) file_get_contents($path)), $model, [
                    'overlays' => ! $generic,
                    'verify' => ! $this->option('no-verify'),
                ]);
            } catch (ReviewFailure $failure) {
                $this->error("  failed: {$failure->errorCode} — {$failure->messageHe()}");
                $rows[] = [$name, 'FAILED', '', '', '', '', '', '', ''];
                continue;
            } finally {
                $model->save();
                $hits += $model->stats()['hits'];
                $misses += $model->stats()['misses'];
            }
            $wall = round(microtime(true) - $started, 1);
            if ($out !== null) {
                file_put_contents($out . '/' . basename($name, '.pdf') . ($generic ? '.generic' : '') . '.json', json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
                @chmod($out . '/' . basename($name, '.pdf') . ($generic ? '.generic' : '') . '.json', 0600);
            }

            $expectation = $expectations[$name] ?? null;
            $score = $expectation === null ? null : ReviewEvalScorer::score($expectation, $result);
            $usage = (array) ($result['usage'] ?? []);
            $replayed = array_sum(array_map(static fn ($s) => (int) ($s['replayed'] ?? 0), (array) ($usage['stages'] ?? [])));
            $calls = array_sum(array_map(static fn ($s) => (int) ($s['calls'] ?? 0), (array) ($usage['stages'] ?? [])));
            $timingFile = $cassettes . '/' . basename($name, '.pdf') . ($generic ? '.generic' : '') . '.timing.json';
            if ($replayed < $calls || $calls === 0) {
                $latency = (float) ($usage['seconds'] ?? $wall);
                @file_put_contents($timingFile, json_encode(['seconds' => $latency, 'at' => now()->toIso8601String()]));
            } else {
                // Replayed: the latency the recording run measured, else an estimate from its calls.
                $latency = is_file($timingFile)
                    ? (float) (json_decode((string) file_get_contents($timingFile), true)['seconds'] ?? 0)
                    : $this->recordedLatency($usage);
            }

            $totals['docs']++;
            $totals['cost'] += (float) ($usage['cost_usd'] ?? 0);
            $totals['seconds'][] = $latency;
            if ($score !== null) {
                $totals['required'] += $score['required'];
                $totals['hit'] += $score['required_hit'];
                $totals['tier_ok'] = ($totals['tier_ok'] ?? 0) + $score['required_tier_ok'];
                $totals['found'] += $score['required_found'];
                $totals['expected_found'] += count(array_filter($score['rows'], static fn ($r) => $r['found']));
                $totals['expected_hit'] += count(array_filter($score['rows'], static fn ($r) => $r['hit']));
                $totals['verdicts_ok'] += $score['verdict_ok'] ? 1 : 0;
                if ($score['expected'] === 0) {
                    $totals['valid_blocking'] += $score['produced_blocking'];
                    $totals['valid_review'] = ($totals['valid_review'] ?? 0) + $score['review_over_allowed'];
                }
                foreach ($score['rows'] as $row) {
                    $mark = $row['hit'] ? '<info>hit</info>  ' : ($row['found'] ? '<comment>found</comment>' : '<error>MISS</error> ');
                    $this->line(sprintf('  %s %-4s p%d %s %s', $mark, $row['id'], $row['page'], $row['required'] ? 'req' : 'opt', mb_substr($row['title_he'], 0, 70)));
                }
                foreach ($score['unmatched_blocking_titles'] as $title) {
                    $this->line('  <fg=red>extra blocking</> ' . mb_substr($title, 0, 110));
                }
            }
            foreach ((array) $result['findings'] as $finding) {
                if (in_array($finding['severity'], ['review', 'note'], true)) {
                    $places = count((array) ($finding['locations'] ?? [])) > 1 ? ' [' . count($finding['locations']) . ' places]' : '';
                    $tag = $finding['severity'] === 'review' ? '<fg=yellow>review</>' : '<fg=gray>note</>  ';
                    $this->line(sprintf('  %s p%s #%d %s%s', $tag, $finding['page'] ?? '-', $finding['number'], mb_substr($finding['title_he'], 0, 100), $places));
                }
            }

            $rows[] = [
                $name,
                $score === null ? '-' : ($score['recall'] === null ? '-' : sprintf('%d/%d', $score['required_hit'], $score['required'])),
                $score === null || $score['bbox_rate'] === null ? '-' : sprintf('%.0f%%', $score['bbox_rate'] * 100),
                $score === null || $score['precision'] === null ? '-' : sprintf('%.0f%%', $score['precision'] * 100),
                sprintf('%d/%d/%d', $result['counts']['blocking'] ?? 0, $result['counts']['review'] ?? 0, $result['counts']['note'] ?? 0),
                ($result['verdict'] ?? '?') . ($score === null ? '' : ($score['verdict_ok'] ? ' ✓' : ' ✗')),
                ($result['form']['rulebook'] ?? 'generic'),
                sprintf('$%.3f', (float) ($usage['cost_usd'] ?? 0)),
                sprintf('%.1fs', $latency),
            ];
        }

        $this->newLine();
        $this->table(['document', 'required hit', 'box', 'precision', 'block/review/note', 'verdict', 'rulebook', 'cost', 'latency'], $rows);
        $seconds = $totals['seconds'];
        sort($seconds);
        $this->line(sprintf(
            'Recall (required, box hit): %d/%d = %.1f%% · found on the right page: %d/%d · box hit rate: %.1f%% · blocking on valid documents: %d · verdicts right: %d/%d · cost: $%.3f total, $%.3f per document · latency: max %.1fs, median %.1fs',
            $totals['hit'],
            $totals['required'],
            $totals['required'] ? 100 * $totals['hit'] / $totals['required'] : 0,
            $totals['found'],
            $totals['required'],
            $totals['expected_found'] ? 100 * $totals['expected_hit'] / $totals['expected_found'] : 0,
            $totals['valid_blocking'],
            $totals['verdicts_ok'],
            $totals['docs'],
            $totals['cost'],
            $totals['docs'] ? $totals['cost'] / $totals['docs'] : 0,
            $seconds === [] ? 0 : end($seconds),
            $seconds === [] ? 0 : $seconds[intdiv(count($seconds), 2)],
        ));
        $this->line(sprintf(
            'Required at their expected tier (none downgraded): %d/%d · review points on valid documents beyond those allowed: %d',
            $totals['tier_ok'] ?? 0,
            $totals['required'],
            $totals['valid_review'] ?? 0,
        ));
        $this->line(sprintf('Model answers: %d replayed, %d asked (%s).', $hits, $misses, $cassettes));

        return self::SUCCESS;
    }

    /**
     * Each document in a process of its own, N at a time, recording its
     * answers; the caller then grades everything from the recordings.
     *
     * @param  list<string>  $files
     */
    private function recordInParallel(string $dir, array $files, int $parallel): void
    {
        $base = [PHP_BINARY, '-d', 'memory_limit=-1', base_path('artisan'), 'review:eval', $dir, '--parallel=1'];
        foreach (['expect', 'cassettes'] as $option) {
            if ($this->option($option)) {
                $base[] = "--{$option}=" . $this->option($option);
            }
        }
        foreach (['record', 'generic', 'no-verify'] as $flag) {
            if ($this->option($flag)) {
                $base[] = "--{$flag}";
            }
        }
        $queue = $files;
        $running = [];
        while ($queue !== [] || $running !== []) {
            while ($queue !== [] && count($running) < $parallel) {
                $file = array_shift($queue);
                $process = new \Symfony\Component\Process\Process(array_merge($base, ['--only=' . basename($file, '.pdf')]));
                $process->setTimeout(900);
                $process->start();
                $running[basename($file)] = $process;
                $this->line('  recording ' . basename($file) . ' …');
            }
            foreach ($running as $name => $process) {
                if (! $process->isRunning()) {
                    if (! $process->isSuccessful()) {
                        $this->warn("  {$name}: " . mb_substr(trim($process->getErrorOutput() ?: $process->getOutput()), -400));
                    }
                    unset($running[$name]);
                }
            }
            usleep(200_000);
        }
    }

    /**
     * A replayed run takes no time, so its latency is estimated from what
     * the recording took: the slowest call of each stage that runs in
     * parallel, added up, plus the engine's share as measured now.
     */
    private function recordedLatency(array $usage): float
    {
        $stages = (array) ($usage['stages'] ?? []);
        $timings = (array) ($usage['timings'] ?? []);
        $read = max((float) ($stages['read']['max_seconds'] ?? 0), (float) ($stages['identify']['max_seconds'] ?? 0));
        $reason = max((float) ($stages['reason']['max_seconds'] ?? 0), (float) ($stages['verify']['max_seconds'] ?? 0));

        return round((float) ($timings['reading'] ?? 0) + $read + $reason + 1.0, 1);
    }
}
