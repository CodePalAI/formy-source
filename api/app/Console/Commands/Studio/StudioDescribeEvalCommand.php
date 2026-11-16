<?php

namespace App\Console\Commands\Studio;

use App\Service\Studio\StudioTemplateDescriber;
use Illuminate\Console\Command;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * The quick builder's "describe in words" on its evaluation cases, against
 * the model it really runs on: each description, the fields it fills in, and
 * the line people see. Reads only; writes nothing.
 *
 *   php artisan studio:describe-eval
 *   php artisan studio:describe-eval --file=/tmp/cases.json   # [{"text": "...", "fields": {...}}]
 */
class StudioDescribeEvalCommand extends Command
{
    protected $signature = 'studio:describe-eval {--file= : a JSON list of {"text", "fields"}; the built-in cases by default}';

    protected $description = 'Runs "describe in words" on its evaluation cases against the real model and prints what each fills in';

    public function handle(StudioTemplateDescriber $describer): int
    {
        $path = (string) ($this->option('file') ?: resource_path('studio/describe-eval.json'));
        $cases = is_file($path) ? json_decode((string) file_get_contents($path), true) : null;
        if (! is_array($cases)) {
            $this->error("No cases in {$path}.");

            return self::FAILURE;
        }

        foreach (array_values($cases) as $index => $case) {
            $text = (string) ($case['text'] ?? '');
            try {
                $answer = $describer->describe($text, (array) ($case['fields'] ?? []));
            } catch (HttpException $exception) {
                $answer = ['fields' => null, 'summary_he' => 'error: ' . $exception->getMessage()];
            }
            $this->line(sprintf('%d. %s', $index + 1, $text === '' ? '(empty)' : $text));
            $this->line('   fields: ' . json_encode($answer['fields'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . (isset($answer['preset']) ? '   preset: ' . $answer['preset'] : ''));
            $this->line('   summary: ' . $answer['summary_he']);
        }

        return self::SUCCESS;
    }
}
