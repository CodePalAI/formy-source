<?php

namespace App\Console\Commands\Review;

use App\Console\Commands\Concerns\WakesStudioEngine;
use App\Service\Review\Eval\ReviewEvalScorer;
use App\Service\Review\Model\CassetteReviewModel;
use App\Service\Review\Model\OpenAiReviewModel;
use App\Service\Review\ReviewFailure;
use App\Service\Review\ReviewPipeline;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Console\Command;
use Symfony\Component\Process\Process;

/**
 * Mutation eval: plants known errors in proposals that are correct, and
 * checks the checker finds them — and nothing else.
 *
 *   php artisan review:mutate ~/samples --spec=mutations.json [--only=menora_valid] [--parallel=4] [--generic]
 *
 * Each mutant whites out one filled region of a valid proposal with the docs
 * engine (a signature, a date, a tick, a height, an answer) — the way an
 * incomplete proposal looks — and expects one finding there: on that page,
 * with a compatible category, its box on the whited-out region. "Caught"
 * counts those; "false alarms" counts blocking findings anywhere else, since
 * the proposal was valid before the change. Mutated PDFs and the model's
 * answers stay next to the samples (`.mutants/`, `.review-cassettes/`); a
 * mutant reuses its original's answers for every page it did not change.
 *
 * The spec (JSON, kept with the samples, never in the repository):
 *   {"documents": {"x_valid.pdf": [{"id", "page", "whiteout": [[x0,y0,x1,y1], ...],
 *     "category", "title_he", "expect_bbox"?}]}}
 */
class ReviewMutateCommand extends Command
{
    use WakesStudioEngine;

    protected $signature = 'review:mutate
                            {dir : Folder of proposal PDFs}
                            {--spec= : Mutation spec JSON (default: <dir>/mutations.json)}
                            {--only=* : Only these base documents}
                            {--mutant=* : Only these mutant ids}
                            {--record : Ask the model again for everything}
                            {--replay : Answer only from recordings}
                            {--generic : Disable every per-form overlay}
                            {--parallel=1 : Base documents at a time (separate processes)}
                            {--out= : Folder to write each mutant\'s answer to}';

    protected $description = 'Plant known errors in valid proposals and check the checker catches them and stays silent elsewhere.';

    public function handle(ReviewPipeline $pipeline, DocsEngineClient $engine): int
    {
        if (! $this->wakeStudioEngine()) {
            return self::FAILURE;
        }

        $dir = rtrim((string) $this->argument('dir'), '/');
        $specPath = (string) ($this->option('spec') ?: $dir . '/mutations.json');
        if (! str_starts_with($specPath, '/')) {
            $specPath = $dir . '/' . $specPath;
        }
        $spec = is_file($specPath) ? (array) (json_decode((string) file_get_contents($specPath), true)['documents'] ?? []) : [];
        if ($spec === []) {
            $this->error("No mutations in {$specPath}.");

            return self::FAILURE;
        }
        $only = array_map(static fn ($n) => preg_replace('/\.pdf$/i', '', (string) $n), (array) $this->option('only'));
        $bases = array_values(array_filter(array_keys($spec), static fn ($name) => $only === [] || in_array(preg_replace('/\.pdf$/i', '', $name), $only, true)));
        $generic = (bool) $this->option('generic');
        $mode = $this->option('replay') ? 'replay' : ($this->option('record') ? 'record' : 'auto');

        $parallel = max(1, (int) $this->option('parallel'));
        if ($parallel > 1 && $mode !== 'replay' && count($bases) > 1) {
            $this->runInParallel($dir, $bases, $parallel);
            $mode = 'replay';
        }

        $cassettes = $dir . '/.review-cassettes';
        $mutantsDir = $dir . '/.mutants';
        if (! is_dir($mutantsDir)) {
            mkdir($mutantsDir, 0700, true);
        }
        $out = $this->option('out') ? rtrim((string) $this->option('out'), '/') : null;
        if ($out !== null && ! is_dir($out)) {
            mkdir($out, 0700, true);
        }
        $onlyMutants = (array) $this->option('mutant');

        $rows = [];
        $total = ['mutants' => 0, 'caught' => 0, 'found' => 0, 'blocking' => 0, 'false_alarms' => 0, 'mutants_with_false_alarm' => 0, 'cost' => 0.0];
        foreach ($bases as $base) {
            $basePath = $dir . '/' . $base;
            if (! is_file($basePath)) {
                $this->warn("Missing {$base}");
                continue;
            }
            $stem = basename($base, '.pdf') . ($generic ? '.generic' : '');
            $model = new CassetteReviewModel(
                $cassettes . '/mutants-' . $stem . '.json',
                $mode,
                $mode === 'replay' ? null : new OpenAiReviewModel(),
                [$cassettes . '/' . $stem . '.json'],
            );
            foreach ((array) $spec[$base] as $mutant) {
                if ($onlyMutants !== [] && ! in_array($mutant['id'], $onlyMutants, true)) {
                    continue;
                }
                $pdfPath = $mutantsDir . '/' . basename($base, '.pdf') . '__' . $mutant['id'] . '.pdf';
                if (! is_file($pdfPath)) {
                    $rects = array_map(static fn ($box) => ['page' => (int) $mutant['page'], 'bbox' => array_map('floatval', $box)], (array) $mutant['whiteout']);
                    $answer = $engine->reviewWhiteout(EngineFile::fromContents($base, (string) file_get_contents($basePath)), $rects);
                    file_put_contents($pdfPath, base64_decode((string) $answer['output_b64']));
                    @chmod($pdfPath, 0600);
                }
                try {
                    $result = $pipeline->run(EngineFile::fromContents($base, (string) file_get_contents($pdfPath)), $model, ['overlays' => ! $generic]);
                } catch (ReviewFailure $failure) {
                    $cause = $failure->getPrevious();
                    $this->error("  {$mutant['id']}: failed — {$failure->errorCode}" . ($cause ? ' (' . class_basename($cause) . ': ' . mb_substr($cause->getMessage(), 0, 160) . ')' : ''));
                    continue;
                } finally {
                    $model->save();
                }
                if ($out !== null) {
                    file_put_contents($out . '/mutant-' . basename($base, '.pdf') . '__' . $mutant['id'] . ($generic ? '.generic' : '') . '.json', json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
                }

                $expected = (array) ($mutant['expect_bbox'] ?? self::union((array) $mutant['whiteout']));
                $strictBox = $expected;
                if (! isset($mutant['expect_bbox']) && in_array($mutant['category'], ['missing_field', 'signature', 'id_number'], true)) {
                    // A whited-out value or signature: a mark on its printed label is right too. In
                    // Hebrew forms the label sits to its right (the golden set accepts the same:
                    // its start-date box covers the value and the label).
                    $width = $expected[2] - $expected[0];
                    $expected = [$expected[0], $expected[1], min(1000, $expected[2] + max(150, 2 * $width)), $expected[3]];
                }
                if (! isset($mutant['expect_bbox']) && in_array($mutant['category'], ['unanswered', 'needs'], true)) {
                    // A whited-out tick: the spot to fix is the question's answer cell, not the glyph.
                    $expected = [max(0, $expected[0] - 30), max(0, $expected[1] - 5), min(1000, $expected[2] + 30), min(1000, $expected[3] + 5)];
                    $strictBox = $expected;
                }
                $strict = ReviewEvalScorer::score([
                    'expected_verdict' => 'blocked',
                    'findings' => [[
                        'id' => $mutant['id'], 'page' => (int) $mutant['page'], 'bbox' => $strictBox,
                        'category' => (string) $mutant['category'], 'severity' => 'blocking', 'required' => true,
                    ]],
                ], $result)['rows'][0];
                $total['strict'] = ($total['strict'] ?? 0) + ($strict['hit'] && in_array($strict['severity'], ['blocking', 'review'], true) ? 1 : 0);
                $score = ReviewEvalScorer::score([
                    'expected_verdict' => 'blocked',
                    'findings' => [[
                        'id' => $mutant['id'], 'page' => (int) $mutant['page'], 'bbox' => $expected,
                        'category' => (string) $mutant['category'], 'severity' => 'blocking', 'required' => true,
                        'title_he' => (string) ($mutant['title_he'] ?? ''),
                    ]],
                ], $result);
                $row = $score['rows'][0];
                // Caught means it changes the verdict: a note in its place is not a catch.
                $row['hit'] = $row['hit'] && in_array($row['severity'], ['blocking', 'review'], true);
                $matchedBlocking = $row['hit'] && $row['severity_ok'];
                $falseAlarms = $score['unmatched_blocking'];
                $total['mutants']++;
                $total['caught'] += $row['hit'] ? 1 : 0;
                $total['found'] += $row['found'] ? 1 : 0;
                $total['blocking'] += $matchedBlocking ? 1 : 0;
                $total['false_alarms'] += $falseAlarms;
                $total['mutants_with_false_alarm'] += $falseAlarms > 0 ? 1 : 0;
                $total['cost'] += (float) ($result['usage']['spent_usd'] ?? 0);
                $mark = $row['hit'] ? ($matchedBlocking ? '<info>caught</info>' : '<comment>caught(review)</comment>') : ($row['found'] ? '<comment>found</comment>' : '<error>MISSED</error>');
                $this->line(sprintf(
                    '  %s %s p%d %s%s',
                    $mark,
                    $mutant['id'],
                    $mutant['page'],
                    mb_substr((string) ($mutant['title_he'] ?? ''), 0, 60),
                    $falseAlarms > 0 ? ' · <fg=red>' . $falseAlarms . ' false alarm(s): ' . mb_substr(implode(' | ', $score['unmatched_blocking_titles']), 0, 160) . '</>' : ''
                ));
                $rows[] = [$base, $mutant['id'], $mutant['page'], $mutant['category'], $row['hit'] ? 'yes' : ($row['found'] ? 'page only' : 'no'), $matchedBlocking ? 'yes' : 'no', $falseAlarms];
            }
        }

        $this->newLine();
        $this->table(['document', 'mutant', 'page', 'category', 'caught', 'blocking', 'false alarms'], $rows);
        $this->line(sprintf(
            'Caught: %d/%d = %.1f%% (as blocking: %d; with the box on the erased spot only: %d) · found on the right page: %d · false alarms: %d blocking findings on %d mutants · spent on model calls in this pass: $%.2f',
            $total['caught'],
            $total['mutants'],
            $total['mutants'] ? 100 * $total['caught'] / $total['mutants'] : 0,
            $total['blocking'],
            $total['strict'] ?? 0,
            $total['found'],
            $total['false_alarms'],
            $total['mutants_with_false_alarm'],
            $total['cost'],
        ));

        return self::SUCCESS;
    }

    /** @param list<list<float|int>> $boxes */
    private static function union(array $boxes): array
    {
        $x0 = $y0 = 1000;
        $x1 = $y1 = 0;
        foreach ($boxes as $box) {
            [$a, $b, $c, $d] = $box;
            $x0 = min($x0, $a);
            $y0 = min($y0, $b);
            $x1 = max($x1, $c);
            $y1 = max($y1, $d);
        }

        return [$x0, $y0, $x1, $y1];
    }

    /** @param list<string> $bases */
    private function runInParallel(string $dir, array $bases, int $parallel): void
    {
        $base = [PHP_BINARY, '-d', 'memory_limit=-1', base_path('artisan'), 'review:mutate', $dir, '--parallel=1'];
        if ($this->option('spec')) {
            $base[] = '--spec=' . $this->option('spec');
        }
        foreach (['record', 'generic'] as $flag) {
            if ($this->option($flag)) {
                $base[] = "--{$flag}";
            }
        }
        foreach ((array) $this->option('mutant') as $mutant) {
            $base[] = '--mutant=' . $mutant;
        }
        $queue = $bases;
        $running = [];
        while ($queue !== [] || $running !== []) {
            while ($queue !== [] && count($running) < $parallel) {
                $name = array_shift($queue);
                $process = new Process(array_merge($base, ['--only=' . basename($name, '.pdf')]));
                $process->setTimeout(3600);
                $process->start();
                $running[$name] = $process;
                $this->line("  mutating {$name} …");
            }
            foreach ($running as $name => $process) {
                if (! $process->isRunning()) {
                    if (! $process->isSuccessful()) {
                        $this->warn("  {$name}: " . mb_substr(trim($process->getErrorOutput() ?: $process->getOutput()), -400));
                    }
                    unset($running[$name]);
                }
            }
            usleep(300_000);
        }
    }
}
