<?php

namespace Tests\Helpers;

use App\Service\Studio\Power\Capacity\ServiceCounts;
use App\Service\Studio\Power\Capacity\StudioCapacity;
use Closure;
use RuntimeException;

/**
 * ECS for the power switch's tests: the two services' counts in memory,
 * every call recorded, a failure on demand. Bound in place of the real
 * capacity, which also makes the switch count as configured.
 */
final class FakeStudioCapacity implements StudioCapacity
{
    /** @var array<string, int> */
    public array $desired;

    /** @var array<string, int|null> Tasks running; null follows the desired count. */
    public array $running = [self::ENGINES => null, self::WORKERS => null];

    /** @var list<array{0: string, 1: int}> */
    public array $scaled = [];

    public int $describes = 0;

    /** @var list<array<string, mixed>> Stopped engine tasks, newest first. */
    public array $stopped = [];

    public ?string $refuse = null;

    /** What the refusal says, when a test needs other words than ECS's. */
    public ?string $refusal = null;

    /** Runs once, after the next describe() has read its counts: something changing them meanwhile. */
    public ?Closure $afterDescribe = null;

    /** Runs once, after the next scale() has changed its count: a slow ECS call, and what happens during it. */
    public ?Closure $afterScale = null;

    public function __construct(int $engines, int $workers)
    {
        $this->desired = [self::ENGINES => $engines, self::WORKERS => $workers];
    }

    public static function bind(int $engines = 1, int $workers = 1): self
    {
        $fake = new self($engines, $workers);
        app()->instance(StudioCapacity::class, $fake);

        return $fake;
    }

    /** @return array{0: int, 1: int} */
    public function pair(): array
    {
        return [$this->desired[self::ENGINES], $this->desired[self::WORKERS]];
    }

    public function describe(): array
    {
        $this->describes++;

        $counts = [
            self::ENGINES => new ServiceCounts($this->desired[self::ENGINES], $this->running[self::ENGINES] ?? $this->desired[self::ENGINES]),
            self::WORKERS => new ServiceCounts($this->desired[self::WORKERS], $this->running[self::WORKERS] ?? $this->desired[self::WORKERS]),
        ];

        $meanwhile = $this->afterDescribe;
        $this->afterDescribe = null;
        if ($meanwhile !== null) {
            $meanwhile();
        }

        return $counts;
    }

    public function scale(string $component, int $desired): void
    {
        if ($this->refuse === $component) {
            throw new RuntimeException($this->refusal ?? "ECS refused to scale {$component}.");
        }

        $this->scaled[] = [$component, $desired];
        $this->desired[$component] = $desired;

        $meanwhile = $this->afterScale;
        $this->afterScale = null;
        if ($meanwhile !== null) {
            $meanwhile();
        }
    }

    public function stoppedEngineTasks(array $skip = []): array
    {
        return [
            'tasks' => array_map(fn (array $task) => (string) $task['task'], $this->stopped),
            'stopped' => array_values(array_filter($this->stopped, fn (array $task) => ! in_array($task['task'], $skip, true))),
        ];
    }
}
