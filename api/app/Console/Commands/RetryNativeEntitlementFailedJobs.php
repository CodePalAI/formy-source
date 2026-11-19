<?php

namespace App\Console\Commands;

use App\Listeners\Billing\HandleSubscriptionCreated;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementWritesFrozen;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Re-queues the jobs a stale native entitlement state failed, once a re-seal
 * has made the state current again.
 *
 * That is every failed `HandleSubscriptionCreated` (a paid upgrade's branding
 * sync, which is idempotent and the job a stale state is known to fail), any
 * other failed job whose recorded exception is the stale-state failure, and
 * any job the entitlement write freeze failed rather than deferred
 * (DeferWhileEntitlementWritesFrozen puts back the ones it can).
 * Run after `native-entitlements:advance`; see
 * docs/development/mcp-durable-operations.mdx.
 */
final class RetryNativeEntitlementFailedJobs extends Command
{
    protected $signature = 'native-entitlements:retry-failed {--dry-run : List the failed jobs without retrying them}';

    protected $description = 'Retry the failed jobs a stale native entitlement state left behind';

    public function handle(): int
    {
        $uuids = [];
        DB::connection(config('queue.failed.database'))
            ->table(config('queue.failed.table', 'failed_jobs'))
            ->select(['id', 'uuid', 'payload', 'exception'])
            ->orderBy('id')
            ->lazyById(100)
            ->each(function (object $job) use (&$uuids): void {
                if ($this->failedOnStaleState($job)) {
                    $uuids[] = (string) $job->uuid;
                }
            });

        if ($uuids === []) {
            $this->info('No failed jobs to retry.');

            return self::SUCCESS;
        }

        if ($this->option('dry-run')) {
            $this->info(count($uuids).' failed job(s) would be retried: '.implode(' ', $uuids));

            return self::SUCCESS;
        }

        $this->info('Retrying '.count($uuids).' failed job(s).');

        return $this->call('queue:retry', ['id' => $uuids]);
    }

    private function failedOnStaleState(object $job): bool
    {
        if (! is_string($job->uuid) || $job->uuid === '') {
            return false;
        }
        if (str_contains((string) $job->exception, EntitlementFailure::Unavailable->value)
            || str_contains((string) $job->exception, EntitlementWritesFrozen::class)) {
            return true;
        }
        $payload = json_decode((string) $job->payload, true);

        return is_array($payload) && ($payload['displayName'] ?? null) === HandleSubscriptionCreated::class;
    }
}
