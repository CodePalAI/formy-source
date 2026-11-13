<?php

use Illuminate\Contracts\Console\Kernel as ConsoleKernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Symfony\Component\Console\Output\NullOutput;
use Tests\Helpers\McpLiveBrowser;

define('LARAVEL_START', microtime(true));
require __DIR__.'/../../Helpers/McpLiveBrowser.php';

try {
    if (PHP_SAPI === 'cli' && ($argv[1] ?? '') === 'database') {
        echo json_encode(McpLiveBrowser::initializeDatabase(), JSON_THROW_ON_ERROR);
        exit(0);
    }
    McpLiveBrowser::verifyDatabase();
    require __DIR__.'/../../../vendor/autoload.php';
    $app = McpLiveBrowser::application();
    if (PHP_SAPI === 'cli-server') {
        header('X-Formy-Mcp-Live-Run: '.getenv('MCP_LIVE_RUN'));
        $kernel = $app->make(HttpKernel::class);
        $response = $kernel->handle($request = Request::capture());
        $response->send();
        $kernel->terminate($request, $response);
    } else {
        $kernel = $app->make(ConsoleKernel::class);
        $kernel->bootstrap();
        if (($argv[1] ?? '') === 'migrate') {
            McpLiveBrowser::require($kernel->call('migrate', ['--force' => true], new NullOutput) === 0);
            echo '{"migrated":true}';
        } elseif (($argv[1] ?? '') === 'seed') {
            $input = stream_get_contents(STDIN, 65537);
            McpLiveBrowser::require(strlen($input) <= 65536);
            echo json_encode(McpLiveBrowser::seed(json_decode($input, true, 32, JSON_THROW_ON_ERROR)), JSON_THROW_ON_ERROR);
        } else {
            throw new RuntimeException('Unsupported live fixture action.');
        }
    }
} catch (Throwable) {
    // This boundary never serializes exception values, process input or framework diagnostics.
    if (PHP_SAPI === 'cli-server') {
        http_response_code(503);
        header('Content-Type: application/json');
        header('Cache-Control: no-store');
        echo '{"error":"live_fixture_boot_failed"}';
    } else {
        fwrite(STDERR, "Owned live fixture failed.\n");
        exit(1);
    }
}
