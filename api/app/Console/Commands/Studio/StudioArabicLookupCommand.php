<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Workspace;
use App\Service\AI\Prompts\Studio\StudioArabicLookupPrompt;
use App\Service\Studio\StudioArabic;
use App\Service\Studio\StudioArabicLookup;
use App\Service\Studio\StudioCompleterFactory;
use App\Service\Studio\StudioTextAnalyzer;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * Switches Document Studio's Arabic lookup on or off, without a deploy, and
 * tries it first on a library's own names against the real model - keeping
 * nothing: the switch, the plans and what is remembered stay as they were.
 *
 *   php artisan studio:arabic-lookup --status
 *   php artisan studio:arabic-lookup --on
 *   php artisan studio:arabic-lookup --off
 *   php artisan studio:arabic-lookup --try=404 --name="משרד הבריאות" --name="שם ישן=>שם חדש" [--folder=…] [--json]
 */
class StudioArabicLookupCommand extends Command
{
    protected $signature = 'studio:arabic-lookup
        {--on : look names up}
        {--off : do not look names up (the default)}
        {--status : say whether names are looked up}
        {--try= : a workspace id: look the --name values up in its library now, with the real model, keeping nothing}
        {--name=* : a Hebrew name to try, or «name=>new name» to have the new name\'s Arabic proposed too}
        {--folder= : with --try, only the forms in this folder and its subfolders}
        {--json : with --try, the whole trial as JSON}';

    protected $description = 'Switches Document Studio\'s Arabic lookup on or off (off by default), says whether it is on, or tries it on a library\'s names without keeping anything';

    public function handle(StudioArabicLookup $lookup, StudioCompleterFactory $completers): int
    {
        if ($this->option('try') !== null) {
            return $this->trial($lookup, $completers);
        }
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioArabicLookup::switchTo((bool) $this->option('on'), 'artisan');
        }

        $state = StudioArabicLookup::state();
        $this->line(sprintf('switch: %s%s', $state['on'] ? 'on' : 'off', $state['at'] ? " (since {$state['at']})" : ' (never switched: off)'));
        $this->line($state['on']
            ? 'a change\'s Hebrew name with no Arabic known is looked up in the forms\' own Arabic'
            : 'a change\'s Hebrew name with no Arabic known has no Arabic row');

        return self::SUCCESS;
    }

    private function trial(StudioArabicLookup $lookup, StudioCompleterFactory $completers): int
    {
        $workspace = Workspace::query()->find((int) $this->option('try'));
        $names = array_values(array_filter(array_map('trim', (array) $this->option('name')), static fn (string $name) => $name !== ''));
        if ($workspace === null || $names === []) {
            $this->error($workspace === null ? 'No such workspace.' : 'Give at least one --name.');

            return self::FAILURE;
        }

        $pairs = array_map(static function (string $name): array {
            [$find, $replace] = array_pad(array_map('trim', explode('=>', $name, 2)), 2, '');
            $definite = preg_match('/^ה\p{Hebrew}{2}/u', $find) === 1 && str_contains(StudioTextAnalyzer::canonical($find), ' ');

            return ['find' => $find, 'replace' => $replace, 'morphology' => $definite ? 'he_definite_np' : 'he_prefixes'];
        }, $names);
        $texts = $this->texts($workspace, $this->option('folder'));
        $calls = [];

        foreach (array_chunk($pairs, StudioArabicLookupPrompt::MAX_NAMES) as $chunk) {
            $completer = null;
            $started = microtime(true);
            $result = $lookup->lookUp($workspace->id, $chunk, $texts, [], function (StudioArabicLookupPrompt $prompt) use ($completers, &$completer): array {
                $prompt->setGptCompleter($completer = $completers->make($prompt->model()));

                return (array) $prompt->execute();
            });
            $calls[] = [
                'names' => array_column($chunk, 'find'),
                'ms' => (int) round((microtime(true) - $started) * 1000),
                'input_tokens' => $completer?->getInputTokens(),
                'output_tokens' => $completer?->getOutputTokens(),
                'equivalents' => $result['equivalents'],
                'trace' => $result['trace'],
            ];
        }

        $report = [
            'workspace_id' => $workspace->id,
            'forms' => count($texts),
            'forms_with_arabic' => count(array_filter($texts, static fn (string $text) => StudioArabic::has($text))),
            'switch' => StudioArabicLookup::state()['on'] ? 'on' : 'off',
            'calls' => $calls,
        ];
        if ($this->option('json')) {
            $this->line((string) json_encode($report, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

            return self::SUCCESS;
        }

        $this->line(sprintf('workspace %d: %d forms read, %d with Arabic; nothing is kept, the switch stays %s', $workspace->id, $report['forms'], $report['forms_with_arabic'], $report['switch']));
        foreach ($calls as $index => $call) {
            $trace = (array) ($call['trace'] ?? []);
            $this->line(sprintf(
                'call %d (%s): %d ms, %s in / %s out tokens%s',
                $index + 1,
                implode(', ', $call['names']),
                $call['ms'],
                $call['input_tokens'] ?? '?',
                $call['output_tokens'] ?? '?',
                isset($trace['error']) ? ' - failed: ' . $trace['error'] : ''
            ));
            if ($call['trace'] === null) {
                $this->line('  not asked: no form has Arabic');

                continue;
            }
            $answers = collect((array) ($trace['answers'] ?? []))->keyBy('name');
            $asked = (array) ($trace['asked'] ?? $call['names']);
            foreach ($call['names'] as $name) {
                $answer = $answers->get($name);
                $this->line('  ' . match (true) {
                    $answer === null && ! in_array($name, $asked, true) => "{$name}: not asked - no form prints it beside Arabic",
                    $answer === null => "{$name}: no answer - the model left it out",
                    $answer['find_ar'] === null => "{$name}: none - the model found no Arabic of it",
                    ($answer['refused']['reason'] ?? null) === 'claimed' => "{$name} → {$answer['find_ar']}: dropped - it holds the Arabic of «{$answer['refused']['name']}»",
                    ($answer['refused']['reason'] ?? null) === 'printed_apart' => "{$name} → {$answer['find_ar']}: dropped - also printed in {$answer['refused']['forms']} forms with Hebrew text that do not print the Hebrew name",
                    ($answer['refused']['reason'] ?? null) === 'printed_alone' => "{$name} → {$answer['find_ar']}: dropped - the Hebrew name is printed without it in {$answer['refused']['forms']} forms with Arabic",
                    ($answer['refused']['reason'] ?? null) === 'shared' => "{$name} → {$answer['find_ar']}: dropped - the same Arabic was answered for «{$answer['refused']['name']}»",
                    ! $answer['kept'] => "{$name} → {$answer['find_ar']}: dropped - no form prints it beside the Hebrew name",
                    default => "{$name} → {$answer['find_ar']}: kept, printed beside it in {$answer['forms']} forms",
                } . match (true) {
                    ($answer['new_text_ar'] ?? null) !== null && isset($answer['new_text_refused']) => " · new name's Arabic {$answer['new_text_ar']} not proposed - it holds the Arabic of «{$answer['new_text_refused']['name']}»",
                    ($answer['new_text_ar'] ?? null) !== null => " · new name proposed: {$answer['new_text_ar']}",
                    default => '',
                } . (isset($answer['library']) ? sprintf(' (the library: %d together, the Arabic without the name in %d, the name without it in %d)', $answer['library']['together'], $answer['library']['apart'], $answer['library']['alone']) : ''));
            }
        }

        return self::SUCCESS;
    }

    /** @return array<string, string> the forms' stored text, by id */
    private function texts(Workspace $workspace, ?string $folder): array
    {
        $texts = [];
        StudioDocument::query()->where('workspace_id', $workspace->id)->whereNotNull('current_version_id')
            ->when($folder !== null && $folder !== '', static fn ($query) => $query->where(static fn ($inner) => $inner->where('folder', $folder)->orWhere('folder', 'like', $folder . '/%')))
            ->with('currentVersion:id,text_excerpt')
            ->orderBy('id')
            ->chunkById(200, function (Collection $documents) use (&$texts) {
                foreach ($documents as $document) {
                    $texts[(string) $document->id] = (string) ($document->currentVersion?->text_excerpt ?? '');
                }
            });

        return $texts;
    }
}
