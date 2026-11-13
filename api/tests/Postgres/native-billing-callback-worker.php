<?php

use App\Models\Workspace;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementManifest;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Database\Connection;
use Illuminate\Http\Client\Factory;
use Illuminate\Queue\Events\JobAttempted;
use Illuminate\Queue\Events\JobExceptionOccurred;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobProcessed;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Queue\Events\JobReleasedAfterException;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpPostgresHarness;

require dirname(__DIR__, 2).'/vendor/autoload.php';

$app = null;
try {
    $app = McpPostgresHarness::boot(fakeEvents: false);
    $input = json_decode(trim(fgets(STDIN)), true, 64, JSON_THROW_ON_ERROR);
    config($input['config']);
    $app->forgetInstance('queue');
    Queue::clearResolvedInstance('queue');
    $policy = DB::table('native_entitlement_policy_state')->where('id', 1)->first();
    $policyMatches = hash_equals($policy->config_fingerprint, app(NativeEntitlementManifest::class)->fingerprint());
    if (! $policyMatches || $policy->writer_generation !== 1 || config('native-entitlements.authority_generation') !== 1) {
        throw new RuntimeException('The billing worker requires the matching real generation-one policy.');
    }

    $httpAttempts = 0;
    Http::swap(new Factory());
    Http::preventStrayRequests();
    Http::fake(static function () use (&$httpAttempts): never {
        $httpAttempts++;
        throw new RuntimeException('Unexpected external HTTP in the native billing worker.');
    });
    $state = static fn (): array => [
        'transaction_level' => DB::transactionLevel(),
        'scope_closed' => app(NativeEntitlementRoots::class)->current() === null,
    ];
    $events = [];
    foreach ([JobProcessing::class, JobProcessed::class, JobFailed::class, JobExceptionOccurred::class,
        JobReleasedAfterException::class, JobAttempted::class] as $eventClass) {
        Event::listen($eventClass, static function ($event) use (&$events, $state): void {
            $events[] = [
                'event' => class_basename($event),
                'job' => $event->job->resolveName(),
                'attempts' => $event->job->attempts(),
                ...$state(),
            ];
        });
    }

    $scopes = [];
    $scopeRecords = [];
    Event::listen('eloquent.retrieved: '.Workspace::class, static function (Workspace $workspace) use ($input, &$scopes, &$scopeRecords): void {
        $scope = app(NativeEntitlementRoots::class)->current();
        if ($scope === null || ! in_array($workspace->id, $input['forms'], true)) {
            return;
        }
        $id = spl_object_id($scope);
        if (isset($scopes[$id])) {
            return;
        }
        $scopes[$id] = $scope;
        $mapping = array_filter($input['forms'], static fn ($workspaceId) => $workspaceId === $workspace->id);
        $scope->assertReadSet(new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspace->id], $mapping));
        $scopeRecords[$id] = [
            'scope_id' => $id,
            'workspace_id' => $workspace->id,
            'transaction_id' => DB::scalar('SELECT txid_current()::text'),
            'transaction_level' => DB::transactionLevel(),
            'witness' => $scope->witness()->value(),
        ];
        $scopeRecords[$id]['tier'] = $workspace->plan_tier;
        $scopeRecords[$id]['remove_branding'] = $workspace->hasFeature('remove_branding');
    });

    $writes = [];
    DB::connection()->beforeExecuting(static function (string $query, array $bindings, Connection $connection) use ($input, &$writes): void {
        if (! str_starts_with($query, 'update "forms"') || ! str_contains($query, '"no_branding"')) {
            return;
        }
        $scope = app(NativeEntitlementRoots::class)->current();
        $writes[] = [
            'form_id' => (int) end($bindings),
            'scope_id' => $scope === null ? null : spl_object_id($scope),
            'transaction_level' => $connection->transactionLevel(),
            'before' => $connection->table('forms')->whereIn('id', array_keys($input['forms']))->orderBy('id')
                ->get(['id', 'no_branding', 'definition_revision'])->all(),
        ];
    });

    $before = $state();
    // This listener declares no retry policy; queue:work's ordinary default is one attempt.
    $exit = Artisan::call('queue:work', [
        'connection' => 'native-billing', '--queue' => $input['queue'],
        '--once' => true, '--sleep' => 0, '--force' => true, '--json' => true,
    ]);
    foreach ($scopes as $id => $scope) {
        $scopeRecords[$id]['closed'] = false;
        try {
            $scope->witness();
        } catch (EntitlementException $exception) {
            $scopeRecords[$id]['closed'] = $exception->failure === EntitlementFailure::IncompatiblePrefix;
        }
    }
    echo json_encode([
        'exit_code' => $exit,
        'process_id' => getmypid(),
        'backend_id' => DB::scalar('SELECT pg_backend_pid()'),
        'queue_manager' => Queue::getFacadeRoot()::class,
        'queue_driver' => Queue::connection()::class,
        'policy_matches' => $policyMatches,
        'writer_generation' => $policy->writer_generation,
        'http_attempts' => $httpAttempts,
        'before' => $before, 'after' => $state(),
        'events' => $events, 'writes' => $writes, 'scopes' => array_values($scopeRecords),
    ], JSON_THROW_ON_ERROR)."\n";
} catch (Throwable $exception) {
    fwrite(STDERR, $exception::class.': '.$exception->getMessage()."\n");
    exit(1);
} finally {
    if ($app !== null) {
        DB::disconnect();
        $app->flush();
    }
}
