<?php

namespace App\Service\Review\Model;

use RuntimeException;

/**
 * Model answers recorded once and replayed later, keyed by what was asked.
 *
 * The key is a hash of the purpose, the model, the effort, the schema and
 * the messages — images included, by their bytes — so a replay answers
 * exactly the questions that were recorded, in any order, and a page that
 * did not change (the untouched pages of a mutated proposal) is answered
 * without asking again. A cassette holds people's details from the
 * documents it was recorded on: it lives next to those documents, never in
 * the repository.
 *
 * Modes: `replay` answers only from the tape (a missing answer is an
 * error), `record` always asks and stores, `auto` replays what it has and
 * records the rest.
 */
class CassetteReviewModel implements ReviewModel
{
    public const VERSION = 1;

    /** @var array<string, array<string, mixed>> */
    private array $entries = [];

    /** @var array<string, array<string, mixed>> Answers read from another recording, never written back. */
    private array $seed = [];

    private bool $dirty = false;

    /** @var array<string, true> calls asked in this run (record mode) */
    private array $askedThisRun = [];

    private int $hits = 0;

    private int $misses = 0;

    /**
     * @param  list<string>  $seeds  other recordings to answer from as well (a
     *                               mutated proposal reuses its original's
     *                               answers for every page that did not change)
     */
    public function __construct(
        private string $path,
        private string $mode = 'auto',
        private ?ReviewModel $inner = null,
        array $seeds = [],
    ) {
        if (! in_array($mode, ['replay', 'record', 'auto'], true)) {
            throw new RuntimeException("Unknown cassette mode [{$mode}].");
        }
        $this->entries = self::read($path);
        foreach ($seeds as $seed) {
            $this->seed += self::read($seed);
        }
        if ($mode !== 'replay' && $inner === null) {
            throw new RuntimeException('Recording needs a model to ask.');
        }
    }

    public function complete(string $purpose, array $messages, array $schema, array $options = []): array
    {
        $key = self::key($purpose, $messages, $schema, $options);

        // Recording asks the model once per run for each distinct call: the same
        // unchanged page met again (in the next mutant of the same proposal) gets
        // the answer recorded this run, so a replay later sees what each answer was
        // built on.
        $recordedNow = $this->mode === 'record' && isset($this->askedThisRun[$key]);
        if ($recordedNow || ($this->mode !== 'record' && (isset($this->entries[$key]) || isset($this->seed[$key])))) {
            $this->hits++;
            $entry = $this->entries[$key] ?? $this->seed[$key];

            return [
                'data' => (array) $entry['data'],
                'usage' => ['replayed' => true] + (array) $entry['usage'],
            ];
        }

        if ($this->mode === 'replay') {
            $this->misses++;
            throw new RuntimeException("No recorded answer for this {$purpose} call ({$key}). Record it with --record.");
        }

        $answer = $this->inner->complete($purpose, $messages, $schema, $options);
        $this->entries[$key] = [
            'purpose' => $purpose,
            'data' => $answer['data'],
            'usage' => $answer['usage'],
            'recorded_at' => now()->toIso8601String(),
        ];
        $this->askedThisRun[$key] = true;
        $this->dirty = true;
        $this->misses++;

        return $answer;
    }

    public function save(): void
    {
        if (! $this->dirty) {
            return;
        }
        $directory = dirname($this->path);
        if (! is_dir($directory)) {
            mkdir($directory, 0700, true);
        }
        file_put_contents($this->path, json_encode([
            'version' => self::VERSION,
            'entries' => $this->entries,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");
        @chmod($this->path, 0600);
        $this->dirty = false;
    }

    /** @return array<string, array<string, mixed>> */
    private static function read(string $path): array
    {
        if (! is_file($path)) {
            return [];
        }
        $data = json_decode((string) file_get_contents($path), true);

        return is_array($data) && ($data['version'] ?? null) === self::VERSION && is_array($data['entries'] ?? null)
            ? $data['entries']
            : [];
    }

    /** @return array{hits: int, misses: int, entries: int} */
    public function stats(): array
    {
        return ['hits' => $this->hits, 'misses' => $this->misses, 'entries' => count($this->entries)];
    }

    public static function key(string $purpose, array $messages, array $schema, array $options): string
    {
        $context = hash_init('sha256');
        hash_update($context, json_encode([
            $purpose,
            (string) ($options['model'] ?? config('review.model')),
            $options['effort'] ?? config('review.reasoning_effort', 'low'),
            $schema,
        ]));
        array_walk_recursive($messages, static function ($value, $key) use ($context): void {
            hash_update($context, "\x1f{$key}\x1e");
            if (is_string($value) && strlen($value) > 4096) {
                hash_update($context, hash('sha256', $value));
            } else {
                hash_update($context, is_scalar($value) || $value === null ? var_export($value, true) : '');
            }
        });

        return substr(hash_final($context), 0, 40);
    }
}
