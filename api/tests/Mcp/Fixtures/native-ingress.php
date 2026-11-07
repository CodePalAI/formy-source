<?php

use Illuminate\Contracts\Console\Kernel as ConsoleKernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Symfony\Component\Console\Output\NullOutput;
use Symfony\Component\HttpFoundation\Response;
use Tests\Helpers\McpLiveBrowser;
use Tests\Helpers\McpNativeIngress;

define('LARAVEL_START', microtime(true));
require __DIR__.'/../../Helpers/McpLiveBrowser.php';
require __DIR__.'/../../Helpers/McpNativeIngress.php';
$http = PHP_SAPI === 'fpm-fcgi';

try {
    McpLiveBrowser::require(getenv('FORMY_MCP_NATIVE_INGRESS_E2E') === '1'
        && ($http || (PHP_SAPI === 'cli' && count($argv) === 2 && in_array($argv[1], McpNativeIngress::ACTIONS, true))));
    require __DIR__.'/../../../vendor/autoload.php';
    $action = $http ? null : $argv[1];
    $provision = ! $http && ! in_array($action, ['worker-once', 'describe-runtime'], true);
    McpLiveBrowser::require(getenv('FORMY_MCP_NATIVE_PROVISION') === ($provision ? '1' : '0'));
    McpNativeIngress::launchProfile();
    $input = $http ? [] : McpNativeIngress::commandInput($action, stream_get_contents(STDIN, 4097));
    if ($action === 'database') {
        echo json_encode(McpLiveBrowser::initializeDatabase(), JSON_THROW_ON_ERROR)."\n";
        exit(0);
    }
    $app = McpLiveBrowser::application($http ? 'native-http' : ($provision ? 'native-provision' : 'native-worker'));
    $kernel = $app->make($http ? HttpKernel::class : ConsoleKernel::class);
} catch (Throwable) {
    if ($http) {
        if (class_exists(Response::class)) {
            (new Response('{"error":"native_fixture_boot_failed"}', 503, [
                'Content-Type' => 'application/json',
                'Cache-Control' => 'private, no-store, max-age=0',
                'X-Content-Type-Options' => 'nosniff',
                'Referrer-Policy' => 'no-referrer',
            ]))->prepare(Request::capture())->send();
        } else {
            http_response_code(503);
            header('Cache-Control: private, no-store, max-age=0');
        }
        exit(1);
    }
    fwrite(STDERR, "Owned native fixture bootstrap failed.\n");
    exit(1);
}

if ($http) {
    $request = Request::capture();
    McpNativeIngress::observeFraming($request);
    $response = $kernel->handle($request);
    $response->headers->set('X-Formy-Mcp-Native-Run', getenv('MCP_LIVE_RUN'));
    $response->send();
    $kernel->terminate($request, $response);
} else {
    $failed = false;
    try {
        $kernel->bootstrap();
        $result = match ($action) {
            'migrate' => ['migrated' => $kernel->call('migrate', ['--force' => true, '--no-interaction' => true], new NullOutput()) === 0],
            'seed' => McpLiveBrowser::seed($input),
            'initialize-empty' => McpNativeIngress::initializeEmptyPolicy($app),
            'seed-export-rows' => McpNativeIngress::seedExportRows($app, $input['selected_forms']),
            'describe-runtime' => McpNativeIngress::describeRuntime($app),
            'worker-once' => McpNativeIngress::workOne($app, $input['operation_id']),
        };
        McpLiveBrowser::require($action !== 'migrate' || $result['migrated'] === true);
        echo json_encode($result, JSON_THROW_ON_ERROR)."\n";
    } catch (Throwable $exception) {
        fwrite(STDERR, "Owned native fixture action failed.\n");
        fwrite(STDERR, 'FORMY_NATIVE_FAILURE '.json_encode(McpNativeIngress::failureDiagnostic($exception), JSON_THROW_ON_ERROR)."\n");
        $failed = true;
    } finally {
        if ($app->resolved('db')) {
            $app->make('db')->disconnect();
        }
    }
    if ($failed) {
        exit(1);
    }
}
