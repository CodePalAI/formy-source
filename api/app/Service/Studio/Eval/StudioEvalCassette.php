<?php

namespace App\Service\Studio\Eval;

use RuntimeException;

/**
 * The model's answers for an eval, recorded once against the real provider
 * and replayed later without it, so the same suite runs in CI with no key and
 * no cost. Answers are kept per case and repeat, in the order the pipeline
 * asked for them; the pipeline is deterministic given its answers, so a
 * replay asks the same questions in the same order.
 */
class StudioEvalCassette
{
    public const VERSION = 1;

    /** @var array<string, list<array<string, mixed>>> */
    private array $tapes = [];

    private ?string $key = null;

    private int $position = 0;

    /** @param array<string, mixed> $meta */
    public function __construct(private array $meta = [])
    {
    }

    public static function load(string $path): self
    {
        $data = is_file($path) ? json_decode((string) file_get_contents($path), true) : null;
        if (! is_array($data) || ($data['version'] ?? null) !== self::VERSION || ! is_array($data['tapes'] ?? null)) {
            throw new RuntimeException("Not a studio eval cassette: {$path}");
        }

        $cassette = new self((array) ($data['meta'] ?? []));
        $cassette->tapes = $data['tapes'];

        return $cassette;
    }

    public function save(string $path): void
    {
        $directory = dirname($path);
        if (! is_dir($directory)) {
            mkdir($directory, 0775, true);
        }

        file_put_contents($path, json_encode([
            'version' => self::VERSION,
            'meta' => $this->meta,
            'tapes' => $this->tapes,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");
    }

    /** Point the tape at one repeat of one case; recording starts it afresh. */
    public function use(string $case, int $repeat, bool $recording): void
    {
        $this->key = "{$case}#{$repeat}";
        $this->position = 0;

        if ($recording) {
            $this->tapes[$this->key] = [];
        }
    }

    /** True when this case has a recording for this repeat. */
    public function has(string $case, int $repeat): bool
    {
        return array_key_exists("{$case}#{$repeat}", $this->tapes);
    }

    /** The number of repeats recorded for a case. */
    public function repeats(string $case): int
    {
        $count = 0;
        while ($this->has($case, $count)) {
            $count++;
        }

        return $count;
    }

    /** @param array<string, mixed> $entry */
    public function record(array $entry): void
    {
        $this->tapes[$this->current()][] = $entry;
    }

    /** @return array<string, mixed> */
    public function next(): array
    {
        $tape = $this->tapes[$this->current()] ?? [];
        $entry = $tape[$this->position] ?? null;

        if (! is_array($entry)) {
            throw new RuntimeException("The cassette has no answer #{$this->position} for {$this->key}: the prompts or the pipeline changed since it was recorded.");
        }
        $this->position++;

        return $entry;
    }

    /** @return array<string, mixed> */
    public function meta(): array
    {
        return $this->meta;
    }

    private function current(): string
    {
        if ($this->key === null) {
            throw new RuntimeException('The cassette is not pointed at a case.');
        }

        return $this->key;
    }
}
