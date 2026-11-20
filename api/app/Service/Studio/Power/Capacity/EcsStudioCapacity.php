<?php

namespace App\Service\Studio\Power\Capacity;

use Aws\Ecs\EcsClient;
use RuntimeException;

/**
 * Studio's two ECS services, through the ECS API. The task role may describe
 * and update only these two services, and list and describe the cluster's
 * tasks (infra/terraform/ecs.tf, task_app_studio_power).
 */
final class EcsStudioCapacity implements StudioCapacity
{
    private ?EcsClient $client = null;

    /**
     * @param  array{connect_timeout?: float|int, timeout?: float|int, retries?: int}  $limits
     */
    public function __construct(
        private readonly string $cluster,
        private readonly string $engineService,
        private readonly string $workerService,
        private readonly string $region,
        private readonly array $limits = [],
    ) {
    }

    public function describe(): array
    {
        $result = $this->client()->describeServices([
            'cluster' => $this->cluster,
            'services' => [$this->engineService, $this->workerService],
        ]);

        $found = [];
        foreach ((array) ($result['services'] ?? []) as $service) {
            $found[(string) ($service['serviceName'] ?? '')] = new ServiceCounts(
                (int) ($service['desiredCount'] ?? 0),
                (int) ($service['runningCount'] ?? 0),
                (int) ($service['pendingCount'] ?? 0),
            );
        }

        foreach ([$this->engineService, $this->workerService] as $name) {
            if (! isset($found[$name])) {
                throw new RuntimeException("ECS did not describe the {$name} service.");
            }
        }

        return [self::ENGINES => $found[$this->engineService], self::WORKERS => $found[$this->workerService]];
    }

    public function scale(string $component, int $desired): void
    {
        $this->client()->updateService([
            'cluster' => $this->cluster,
            'service' => $component === self::ENGINES ? $this->engineService : $this->workerService,
            'desiredCount' => max(0, $desired),
        ]);
    }

    public function stoppedEngineTasks(array $skip = []): array
    {
        $tasks = array_values(array_map('strval', (array) ($this->client()->listTasks([
            'cluster' => $this->cluster,
            'serviceName' => $this->engineService,
            'desiredStatus' => 'STOPPED',
            'maxResults' => 100,
        ])['taskArns'] ?? [])));

        $fresh = array_values(array_diff($tasks, $skip));
        if ($fresh === []) {
            return ['tasks' => $tasks, 'stopped' => []];
        }

        $stopped = [];
        foreach ((array) ($this->client()->describeTasks(['cluster' => $this->cluster, 'tasks' => $fresh])['tasks'] ?? []) as $task) {
            $stopped[] = [
                'task' => (string) ($task['taskArn'] ?? ''),
                'stopped_at' => isset($task['stoppedAt']) ? (string) $task['stoppedAt'] : null,
                'stop_code' => isset($task['stopCode']) ? (string) $task['stopCode'] : null,
                'reason' => isset($task['stoppedReason']) ? (string) $task['stoppedReason'] : null,
                'containers' => array_map(static fn ($container) => [
                    'exit_code' => isset($container['exitCode']) ? (int) $container['exitCode'] : null,
                    'reason' => isset($container['reason']) ? (string) $container['reason'] : null,
                ], (array) ($task['containers'] ?? [])),
            ];
        }

        return ['tasks' => $tasks, 'stopped' => $stopped];
    }

    private function client(): EcsClient
    {
        return $this->client ??= new EcsClient([
            'version' => '2014-11-13',
            'region' => $this->region,
            'retries' => max(0, (int) ($this->limits['retries'] ?? 1)),
            'http' => [
                'connect_timeout' => (float) ($this->limits['connect_timeout'] ?? 2),
                'timeout' => (float) ($this->limits['timeout'] ?? 5),
            ],
        ]);
    }
}
