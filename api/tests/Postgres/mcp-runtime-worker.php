<?php

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use Illuminate\Queue\WorkerOptions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Tests\Helpers\McpManagedInstallation;
use Tests\Helpers\McpPostgresHarness;

require dirname(__DIR__, 2).'/vendor/autoload.php';

$wire = fgets(STDIN, 262144);
if (! is_string($wire)) {
    throw new RuntimeException('Missing isolated runtime worker configuration.');
}
$input = json_decode($wire, true, 32, JSON_THROW_ON_ERROR);
$app = McpPostgresHarness::application();
$root = $input['root'] ?? null;
if (! is_string($root) || dirname($root) !== dirname(getenv('APP_CONFIG_CACHE'))
    || ! preg_match('/\Aoperation-runtime-[a-f0-9]{24}\z/', basename($root)) || is_link($root)
    || ! is_file($root.'/.test-owner') || is_link($root.'/.test-owner')
    || file_get_contents($root.'/.test-owner') !== hash('sha256', __DIR__.'/McpOperationRuntimeTest.php')) {
    throw new RuntimeException('Runtime workers require their current-run private storage directory.');
}
McpManagedInstallation::boot([...$input['config'], 'filesystems.disks.mcp-private.root' => $root.'/objects'], app: $app);
app('queue.worker')->runNextJob('database', app(OperationLimits::class)->queue(), new WorkerOptions(sleep: 0, maxTries: 1));
$operation = McpOperation::findOrFail($input['operation_id']);
echo json_encode([
    'state' => $operation->state,
    'effect_state' => $operation->effects()->sole()->state->value,
    'synthetic_adapter' => app(OperationAdapters::class)->has('sending.dispatch', 1),
    'admission_enabled' => app(McpOperationInstallation::class)->admissionsEnabled(),
    'resource_route' => Route::has('mcp.resource'),
    'artifact_route' => Route::has('mcp.artifacts.content'),
], JSON_THROW_ON_ERROR)."\n";
DB::disconnect();
