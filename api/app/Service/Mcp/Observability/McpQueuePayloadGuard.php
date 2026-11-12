<?php

namespace App\Service\Mcp\Observability;

use App\Jobs\Admin\SendAdminAlert;
use App\Jobs\Forms\CheckFormSafety;
use App\Jobs\Mcp\ExecuteMcpEffect;
use App\Listeners\Forms\FormSpamCheckListener;
use App\Mail\AdminAlertMail;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use JsonException;
use stdClass;

final class McpQueuePayloadGuard
{
    public function handle(JobQueueing $event): void
    {
        $effectJob = $event->job instanceof ExecuteMcpEffect || $event->job instanceof CheckFormSafety || $event->job instanceof SendAdminAlert;
        try {
            $payload = json_decode($event->payload, flags: JSON_THROW_ON_ERROR, depth: 32);
        } catch (JsonException) {
            $payload = null;
        }
        if (! $effectJob && ! $this->claimsEffect($event->job, $payload)) {
            return;
        }

        $private = McpPrivateExecution::currentEvent() !== null;
        app(McpPrivateExecution::class)->run(function () use ($event, $effectJob, $private, $payload): void {
            if (! $private || ! $effectJob || ! in_array(get_class($event->job), [ExecuteMcpEffect::class, CheckFormSafety::class, SendAdminAlert::class], true)
                || ! $payload instanceof stdClass || strlen($event->payload) > 8192) {
                $this->reject();
            }
            $this->validate($event->job, $payload);
        });
    }

    public function failed(JobFailed $event): ?bool
    {
        $body = $event->job->getRawBody();
        try {
            $payload = json_decode($body, flags: JSON_THROW_ON_ERROR, depth: 32);
        } catch (JsonException) {
            $payload = null;
        }
        if (! $this->claimsEffect(null, $payload)) {
            return null;
        }

        $rejected = false;
        app(McpPrivateExecution::class)->run(function () use ($event, $body, $payload, &$rejected): void {
            $context = McpPrivateExecution::currentEvent();
            $event->exception = McpPrivateExecutionFailure::from($event->exception, $context);
            try {
                $command = $payload->data->command ?? null;
                if (strlen($body) > 8192 || ! is_string($command)) {
                    $this->reject();
                }
                if (($payload->data->commandName ?? null) === SendAdminAlert::class
                    && preg_match('/s:10:"deliveryId";s:36:"([0-9a-fA-F-]{36})";/', $command, $match)
                    && Str::isUuid($match[1])) {
                    $job = new SendAdminAlert($match[1]);
                } elseif (($payload->data->commandName ?? null) === CheckFormSafety::class
                    && preg_match('/s:6:"formId";i:([1-9][0-9]{0,15});/', $command, $match)
                    && (int) $match[1] <= 9007199254740991) {
                    $job = new CheckFormSafety((int) $match[1]);
                } elseif (($payload->data->commandName ?? null) === ExecuteMcpEffect::class
                    && preg_match('/s:8:"effectId";s:36:"([0-9a-fA-F-]{36})";/', $command, $match)
                    && Str::isUuid($match[1])) {
                    $job = new ExecuteMcpEffect($match[1]);
                } else {
                    $this->reject();
                }
                $this->validate($job, $payload, executing: true);
            } catch (McpQueuePayloadRejected $exception) {
                $rejected = true;
                $failure = McpPrivateExecutionFailure::from($exception, $context);
                Log::channel('exceptions')->error($failure->event->message, ['mcp' => $failure->event]);
            }
        });

        // Halt later storage listeners instead of copying an unsafe legacy body to failed_jobs.
        return $rejected ? false : null;
    }

    public function assertExecution(ExecuteMcpEffect|CheckFormSafety|SendAdminAlert $job): void
    {
        if (McpPrivateExecution::currentEvent() === null || $job->job === null || $job->job->attempts() !== 1) {
            $this->reject();
        }
        if ($job instanceof CheckFormSafety) {
            $this->assertFormSafetyConnection($job->job->getConnectionName());
        } elseif ($job instanceof SendAdminAlert) {
            $this->assertNativeConnection($job->job->getConnectionName(), SendAdminAlert::TIMEOUT_SECONDS);
        }
        $body = $job->job->getRawBody();
        if (strlen($body) > 8192) {
            $this->reject();
        }
        $payload = json_decode($body, flags: JSON_THROW_ON_ERROR, depth: 32);
        if (! $payload instanceof stdClass) {
            $this->reject();
        }
        $this->validate($job, $payload, executing: true);
    }

    public function assertFormSafetyConnection(mixed $connection): void
    {
        $this->assertNativeConnection($connection, CheckFormSafety::TIMEOUT_SECONDS);
    }

    public function assertNativeConnection(mixed $connection, int $timeout): void
    {
        if (! in_array($timeout, [CheckFormSafety::TIMEOUT_SECONDS, SendAdminAlert::TIMEOUT_SECONDS], true)) {
            $this->reject();
        }
        $driver = is_string($connection) ? config('queue.connections.'.$connection.'.driver') : null;
        if (! in_array($driver, ['sync', 'database', 'redis'], true)) {
            $this->reject();
        }
        $retryAfter = config('queue.connections.'.$connection.'.retry_after');
        if ($driver !== 'sync' && (! is_int($retryAfter) || $retryAfter <= $timeout)) {
            $this->reject();
        }
    }

    private function validate(ExecuteMcpEffect|CheckFormSafety|SendAdminAlert $job, stdClass $payload, bool $executing = false): void
    {
        $class = get_class($job);
        $canonical = match (true) {
            $job instanceof CheckFormSafety => new CheckFormSafety($job->formId),
            $job instanceof SendAdminAlert => new SendAdminAlert($job->deliveryId),
            default => new ExecuteMcpEffect($job->effectId),
        };
        $expected = [
            'displayName' => $class,
            'job' => 'Illuminate\Queue\CallQueuedHandler@call',
            'maxTries' => 1,
            'maxExceptions' => null,
            'failOnTimeout' => true,
            'backoff' => null,
            'timeout' => $canonical->timeout,
            'retryUntil' => null,
            'delay' => null,
        ];
        foreach ($expected as $key => $value) {
            if (! property_exists($payload, $key) || $payload->{$key} !== $value) {
                $this->reject();
            }
        }
        // laravel/horizon replaces the `redis` connector: its RedisQueue sets `id` to the
        // payload uuid, and its pushRaw adds type/tags/silenced/pushedAt to the stored body.
        $horizon = ['type', 'tags', 'silenced', 'pushedAt'];
        $optional = ['illuminate:log:context', 'id', 'attempts', 'sentry_baggage_data', 'sentry_trace_parent_data', 'sentry_publish_time', ...$horizon];
        if (array_diff(array_keys(get_object_vars($payload)), [...array_keys($expected), 'uuid', 'data', 'createdAt', ...$optional]) !== []
            || ! is_string($payload->uuid ?? null) || ! Str::isUuid($payload->uuid)
            || ! is_int($payload->createdAt ?? null) || $payload->createdAt < 0
            || $payload->createdAt > 9007199254740991
            || ! ($payload->data ?? null) instanceof stdClass
            || count(get_object_vars($payload->data)) !== 3) {
            $this->reject();
        }
        foreach ([
            'commandName' => $class,
            'command' => serialize($canonical),
            'batchId' => null,
        ] as $key => $value) {
            if (! property_exists($payload->data, $key) || $payload->data->{$key} !== $value) {
                $this->reject();
            }
        }
        if (property_exists($payload, 'illuminate:log:context') && $payload->{'illuminate:log:context'} !== null) {
            $this->reject();
        }
        // A Redis body is the ready-queue copy in both phases: RedisJob::getRawBody() returns
        // it unchanged and only the reserved copy carries the incremented attempt count.
        if (property_exists($payload, 'id') || property_exists($payload, 'attempts')) {
            if (! is_string($payload->id ?? null)
                || (! preg_match('/\A[A-Za-z0-9]{32}\z/', $payload->id) && $payload->id !== $payload->uuid)
                || ! property_exists($payload, 'attempts') || $payload->attempts !== 0) {
                $this->reject();
            }
        }
        if (array_intersect($horizon, array_keys(get_object_vars($payload))) !== []) {
            if (! property_exists($payload, 'id') || ($payload->type ?? null) !== 'job' || ($payload->tags ?? null) !== []
                || ! is_bool($payload->silenced ?? null) || ! is_string($payload->pushedAt ?? null)
                || ! preg_match('/\A[0-9]{1,17}(?:\.[0-9]{1,17})?\z/', $payload->pushedAt)) {
                $this->reject();
            }
        }
        if (property_exists($payload, 'sentry_baggage_data') || property_exists($payload, 'sentry_trace_parent_data')
            || property_exists($payload, 'sentry_publish_time')) {
            $trace = $payload->sentry_trace_parent_data ?? null;
            if (($payload->sentry_baggage_data ?? null) !== ''
                || ! is_string($trace) || ($trace !== '' && ! preg_match('/\A[0-9a-f]{32}-[0-9a-f]{16}\z/', $trace))
                || (! $executing && $trace !== \Sentry\getTraceparent())
                || (! is_float($payload->sentry_publish_time ?? null) && ! is_int($payload->sentry_publish_time ?? null))
                || ! is_finite($payload->sentry_publish_time) || $payload->sentry_publish_time <= 0) {
                $this->reject();
            }
        }
    }

    private function reject(): never
    {
        throw new McpQueuePayloadRejected();
    }

    private function isEffectName(mixed $name): bool
    {
        if (! is_string($name)) {
            return false;
        }
        $name = ltrim(explode('@', $name, 2)[0], '\\');
        foreach ([ExecuteMcpEffect::class, CheckFormSafety::class, SendAdminAlert::class, FormSpamCheckListener::class, AdminAlertMail::class] as $class) {
            if (strcasecmp($name, $class) === 0) {
                return true;
            }
        }

        return false;
    }

    private function claimsEffect(mixed $job, mixed $payload): bool
    {
        $command = $payload instanceof stdClass && ($payload->data ?? null) instanceof stdClass
            ? ($payload->data->command ?? null) : null;

        return $this->isEffectName($job)
            || ($payload instanceof stdClass && $this->isEffectName($payload->displayName ?? null))
            || ($payload instanceof stdClass && $this->isEffectName($payload->job ?? null))
            || ($payload instanceof stdClass && ($payload->data ?? null) instanceof stdClass
                && $this->isEffectName($payload->data->commandName ?? null))
            || (is_string($command) && preg_match('/\AO:[0-9]+:"([^"]{1,200})":/', $command, $match)
                && $this->isEffectName($match[1]));
    }
}
