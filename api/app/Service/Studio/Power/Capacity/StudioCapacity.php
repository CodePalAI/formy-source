<?php

namespace App\Service\Studio\Power\Capacity;

/**
 * What runs Studio: the docs engines (formy-docs) and the documents workers
 * (formy-queue-documents). The ECS implementation is the real one; tests bind
 * a fake to this interface.
 */
interface StudioCapacity
{
    public const ENGINES = 'engines';

    public const WORKERS = 'workers';

    /** @return array{engines: ServiceCounts, workers: ServiceCounts} */
    public function describe(): array;

    /** Ask ECS for this many tasks of one of the two services. */
    public function scale(string $component, int $desired): void;

    /**
     * The engine tasks ECS stopped recently and still remembers (about an
     * hour), newest first: `{task, stopped_at, stop_code, reason, containers:
     * list<{exit_code, reason}>}`. Only tasks not in `$skip` are described.
     *
     * @param  list<string>  $skip  task ARNs already looked at
     * @return array{tasks: list<string>, stopped: list<array<string, mixed>>}
     */
    public function stoppedEngineTasks(array $skip = []): array;
}
