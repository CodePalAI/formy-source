<?php

use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Cancellation\CancellationModule;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\OutboxWorker;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\NativeEntitlementInstallation;

require __DIR__.'/../../vendor/autoload.php';

ini_set('zend.exception_ignore_args', '1');
$file = $argv[1] ?? '';
$directory = realpath(dirname($file));
$runtime = realpath(dirname(getenv('APP_CONFIG_CACHE')));
if ($directory === false || $runtime === false || ! str_starts_with($directory, $runtime.'/cancellation-')
    || is_link($directory) || is_link($file) || ! preg_match('/\Aworker-[0-9]+\.json\z/', basename($file))
    || file_get_contents($directory.'/.owner') !== hash('sha256', dirname(__DIR__).'/Helpers/McpCancellationHttpTestCase.php')
    || (fileperms($file) & 0777) !== 0600) {
    throw new RuntimeException('The cancellation worker requires its current-checkout owned fixture file.');
}
$request = json_decode(file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
$prefix = substr($file, 0, -5);
$app = NativeEntitlementInstallation::boot($request['configuration'], installed: true);
(new CancellationModule())->register($app);
$pid = (int) DB::selectOne('SELECT pg_backend_pid() AS pid')->pid;
// The parent decodes `.ready` the moment it exists. file_put_contents creates
// the file empty before writing it, so publish through an atomic rename.
file_put_contents($prefix.'.ready.tmp', json_encode(['pid' => $pid], JSON_THROW_ON_ERROR));
rename($prefix.'.ready.tmp', $prefix.'.ready');
$payload = $request['payload'];
$gate = $request['gate'];
$held = false;
$pairs = [];
$pause = static function () use ($prefix, &$held): void {
    if ($held) {
        return;
    }
    $held = true;
    file_put_contents($prefix.'.held', 'held');
    $deadline = microtime(true) + 25;
    do {
        clearstatcache();
        if (is_file($prefix.'.release')) {
            return;
        }
        usleep(10000);
    } while (microtime(true) < $deadline);
    throw new RuntimeException('The owned cancellation worker barrier was not released.');
};
DB::connection()->beforeExecuting(static function (string $sql) use ($gate, $pause): void {
    if ($gate === 'before_root' && DB::transactionLevel() > 0
        && preg_match('/\bfor (?:no key )?update\b|\bfor (?:key )?share\b/', $sql)) {
        $pause();
    }
});
DB::listen(static function (QueryExecuted $query) use ($gate, $pause, $payload, &$pairs): void {
    $sql = $query->sql;
    if (str_contains($sql, '"mcp_operations"') && str_contains($sql, 'order by "id"') && str_contains($sql, 'for update')) {
        $ids = array_values(array_filter($query->bindings, static fn ($id) => is_string($id) && Str::isUuid($id)));
        if ($ids !== []) {
            $pairs[] = $ids;
        }
    }
    if ($gate === 'body' && str_starts_with($sql, 'select') && str_contains($sql, '"mcp_execution_grants"')
        && str_contains($sql, '"operation_id" in') && str_contains($sql, 'for update')) {
        $pause();
    }
    if ($gate === 'after_stop' && str_starts_with($sql, 'update "mcp_operations"')
        && str_contains($sql, '"cancel_requested_at"') && in_array($payload['target_id'] ?? '', $query->bindings, true)) {
        $pause();
    }
});
$result = null;
$error = null;
try {
    $result = match ($request['action']) {
        'admit' => (static function () use ($payload): array {
            $key = $payload['key'];
            $outcome = app(OperationLedger::class)->startDurableProjected(
                McpOAuth::context($payload['access_token']),
                'operations.cancel',
                (object) ['operation_id' => $payload['target_id'], 'idempotency_key' => $key],
                $key,
            );

            return ['operation_id' => $outcome->receipt->operation_id, 'state' => $outcome->receipt->state];
        })(),
        'approve' => (static function () use ($app, $payload): array {
            McpOAuth::resetAuth();
            $request = Request::create('/mcp/approvals/'.$payload['approval_id'].'/decision', 'POST', server: [
                'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$payload['browser'],
            ], content: json_encode($payload['body'], JSON_THROW_ON_ERROR));
            $kernel = $app->make(Kernel::class);
            $response = $kernel->handle($request);
            $kernel->terminate($request, $response);

            return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true, 64, JSON_THROW_ON_ERROR)];
        })(),
        'result' => app(OperationLedger::class)->result(McpOAuth::context($payload['access_token']), $payload['operation_id']),
        'status' => app(OperationLedger::class)->status(McpOAuth::context($payload['access_token']), $payload['operation_id']),
        'claim' => app(OutboxWorker::class)->claim($payload['effect_id']),
        'erase' => app(OperationMaintenance::class)->erase(McpOperation::findOrFail($payload['operation_id'])),
        'revoke' => app(McpRevocationService::class)->connection($payload['connection_id']),
        'grant' => app(AdminSubscriptionService::class)->grantTier(User::findOrFail($payload['user_id']), 'pro', 30)->id,
        'advance' => (static function (): int {
            if (Artisan::call('down') !== 0) {
                throw new RuntimeException('Cannot enter owned native qualification maintenance.');
            }
            try {
                if (Artisan::call('native-entitlements:advance', ['--acknowledge-writer-drain' => true]) !== 0) {
                    throw new RuntimeException('The actual native epoch command failed.');
                }

                return DB::table('native_entitlement_policy_state')->where('id', 1)->value('operator_revision');
            } finally {
                if (Artisan::call('up') !== 0) {
                    throw new RuntimeException('Cannot leave owned native qualification maintenance.');
                }
            }
        })(),
        default => throw new RuntimeException('Unknown bounded cancellation qualification action.'),
    };
} catch (OperationException $failure) {
    $error = $failure->failure->value;
} catch (McpOAuthException $failure) {
    $error = $failure->error;
}
echo json_encode(['result' => $result, 'error' => $error, 'pairs' => $pairs, 'held' => $held], JSON_THROW_ON_ERROR)."\n";
DB::disconnect();
