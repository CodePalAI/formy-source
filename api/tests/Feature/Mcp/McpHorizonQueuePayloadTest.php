<?php

use App\Http\Resources\FormResource;
use App\Jobs\Admin\SendAdminAlert;
use App\Jobs\Forms\CheckFormSafety;
use App\Jobs\Mcp\ExecuteMcpEffect;
use App\Models\Forms\Form;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Mcp\Observability\McpPrivateQueueDispatch;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use App\Service\Mcp\Observability\McpQueuePayloadRejected;
use Illuminate\Queue\Connectors\ConnectorInterface;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Jobs\RedisJob;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Str;
use Laravel\Horizon\JobPayload;
use Laravel\Horizon\RedisQueue as HorizonRedisQueue;

/*
 * Production's `redis` connector is laravel/horizon's (auto-discovered). Its payloads differ
 * from Laravel's RedisQueue: `id` is the job uuid, and pushRaw adds type/tags/silenced/pushedAt
 * to the stored body. The sync and database drivers used by the rest of the suite never put
 * that shape in front of the guard, which is how every production form save came to fail.
 */

function mcpHorizonQueue(): HorizonRedisQueue
{
    $queue = new class (app('redis'), 'default', null, 360) extends HorizonRedisQueue {
        public array $stored = [];

        public function pushRaw($payload, $queue = null, array $options = [])
        {
            // Horizon's own pushRaw preparation, without the Redis round trip.
            $prepared = (new JobPayload($payload))->prepare($this->lastPushed);
            $this->stored[] = $prepared->value;

            return $prepared->id();
        }

        public function deleteReserved($queue, $job)
        {
        }
    };
    app('queue')->addConnector('redis', fn () => new class ($queue) implements ConnectorInterface {
        public function __construct(private HorizonRedisQueue $queue)
        {
        }

        public function connect(array $config)
        {
            return $this->queue;
        }
    });
    config(['queue.default' => 'redis']);

    return $queue;
}

/** Reserve a stored body like RedisQueue's pop script: only the reserved copy counts the attempt. */
function mcpHorizonReserve(HorizonRedisQueue $queue, string $stored): RedisJob
{
    $reserved = json_decode($stored, true);
    $reserved['attempts']++;

    return new RedisJob(app(), $queue, $stored, json_encode($reserved), 'redis', 'default');
}

function mcpHorizonStored(HorizonRedisQueue $queue, string $class): string
{
    $bodies = array_values(array_filter(
        $queue->stored,
        fn (string $body): bool => json_decode($body)->displayName === $class,
    ));
    expect($bodies)->toHaveCount(1);

    return $bodies[0];
}

function mcpHorizonAssertExecution(HorizonRedisQueue $queue, string $stored): void
{
    $job = unserialize(json_decode($stored)->data->command);
    $job->setJob(mcpHorizonReserve($queue, $stored));
    app(McpPrivateExecution::class)->run(static function () use ($job): void {
        app(McpQueuePayloadGuard::class)->assertExecution($job);
    });
}

function mcpHorizonRejection(Closure $work): ?string
{
    try {
        $work();
    } catch (McpPrivateExecutionFailure $failure) {
        return (fn () => $this->metadata['exception_type'] ?? null)->call($failure->event);
    }

    return null;
}

it('creates a form over the Horizon redis queue and runs its safety check on the worker', function () {
    $queue = mcpHorizonQueue();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $data = (new FormResource($this->makeForm($user, $workspace)))->toArray(request());

    $this->postJson(route('open.forms.store'), $data)->assertSuccessful();

    $stored = mcpHorizonStored($queue, CheckFormSafety::class);
    $payload = json_decode($stored);
    expect(Form::count())->toBe(1)
        ->and($payload->id)->toBe($payload->uuid)
        ->and($payload->attempts)->toBe(0)
        ->and($payload->type)->toBe('job')
        ->and($payload->tags)->toBe([]);

    // The worker path: McpNativeSafetyPrivacy middleware and handle() both assert execution.
    mcpHorizonReserve($queue, $stored)->fire();
});

it('accepts every guarded job from a Horizon body at queueing, execution and failure', function () {
    $queue = mcpHorizonQueue();
    $dispatch = app(McpPrivateQueueDispatch::class);
    $dispatch->dispatch((string) Str::uuid());
    $dispatch->dispatchAdminAlert((string) Str::uuid());
    $dispatch->dispatchFormSafety(1);

    foreach ([ExecuteMcpEffect::class, SendAdminAlert::class, CheckFormSafety::class] as $class) {
        $stored = mcpHorizonStored($queue, $class);
        expect(mcpHorizonRejection(fn () => mcpHorizonAssertExecution($queue, $stored)))->toBeNull()
            ->and(app(McpQueuePayloadGuard::class)->failed(
                new JobFailed('redis', mcpHorizonReserve($queue, $stored), new RuntimeException('failed')),
            ))->toBeNull();
    }
});

it('still rejects Horizon bodies that are retried or carry data', function (Closure $mutate) {
    $queue = mcpHorizonQueue();
    app(McpPrivateQueueDispatch::class)->dispatchFormSafety(1);
    $body = json_decode(mcpHorizonStored($queue, CheckFormSafety::class), true);
    $stored = json_encode($mutate($body));

    expect(mcpHorizonRejection(fn () => mcpHorizonAssertExecution($queue, $stored)))
        ->toBe(McpQueuePayloadRejected::class)
        ->and(app(McpQueuePayloadGuard::class)->failed(
            new JobFailed('redis', mcpHorizonReserve($queue, $stored), new RuntimeException('failed')),
        ))->toBeFalse();
})->with([
    'a retried reservation' => [fn (array $body) => [...$body, 'attempts' => 1]],
    'an id that is neither random nor the uuid' => [fn (array $body) => [...$body, 'id' => (string) Str::uuid()]],
    'model tags' => [fn (array $body) => [...$body, 'tags' => ['App\Models\User:1']]],
    'a non-job type' => [fn (array $body) => [...$body, 'type' => 'mail']],
    'a non-boolean silence flag' => [fn (array $body) => [...$body, 'silenced' => 'no']],
    'a non-numeric push time' => [fn (array $body) => [...$body, 'pushedAt' => 'private']],
    'a partial Horizon envelope' => [fn (array $body) => array_diff_key($body, ['pushedAt' => true])],
    'an unknown key' => [fn (array $body) => [...$body, 'context' => 'private']],
]);

it('keeps rejecting a Horizon body queued outside private execution', function () {
    mcpHorizonQueue();

    expect(mcpHorizonRejection(fn () => Bus::dispatch(new CheckFormSafety(1))))
        ->toBe(McpQueuePayloadRejected::class);
});
