<?php

use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Tests\Helpers\NativeEntitlementInstallation;

require __DIR__.'/../../vendor/autoload.php';

$command = $argv[1] ?? '';
$case = $argv[2] ?? 'qualified';
$overrides = match ($case) {
    'default-off' => ['native-entitlements.authority_generation' => 0],
    'unsupported-generation' => ['native-entitlements.authority_generation' => 2],
    'string-generation' => ['native-entitlements.authority_generation' => '1'],
    'wrong-driver' => [
        'database.default' => 'sqlite',
        'database.connections.sqlite.database' => ':memory:',
    ],
    default => [],
};

if ($command === 'probe') {
    $app = NativeEntitlementInstallation::boot($overrides);
    $capability = $app->make(NativeEntitlementCapabilities::class);
    DB::enableQueryLog();
    DB::flushQueryLog();
    $profiles = [];
    foreach (EntitlementProfile::cases() as $profile) {
        $profiles[$profile->value] = $capability->supports($profile);
    }
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    echo json_encode([
        'profiles' => $profiles, 'support_queries' => $queries,
        'resource' => Route::has('mcp.resource'),
        'admission' => config('mcp.formy.operations.admission_enabled'),
        'modules' => config('mcp.formy.operations.modules'),
        'artifacts' => config('mcp.formy.artifacts.enabled'),
    ], JSON_THROW_ON_ERROR)."\n";
    exit(0);
}
if (! in_array($command, ['prepare', 'scenario'], true)) {
    throw new RuntimeException('Unknown native capability qualification command.');
}

NativeEntitlementInstallation::boot(['native-entitlements.authority_generation' => 0]);
$before = DB::table('native_entitlement_policy_state')->where('id', 1)->value('operator_revision');
config(['native-entitlements.authority_generation' => 1]);
if (Artisan::call('down') !== 0) {
    throw new RuntimeException('Cannot enter owned qualification maintenance.');
}
try {
    if (Artisan::call('native-entitlements:advance', ['--acknowledge-writer-drain' => true]) !== 0) {
        throw new RuntimeException('The real native epoch command failed.');
    }
} finally {
    if (Artisan::call('up') !== 0) {
        throw new RuntimeException('Cannot leave owned qualification maintenance.');
    }
}
$state = DB::table('native_entitlement_policy_state')->where('id', 1)->first();
if ($command === 'prepare') {
    echo json_encode(['before' => $before, 'after' => $state->operator_revision], JSON_THROW_ON_ERROR)."\n";
    exit(0);
}

try {
    match ($case) {
        'missing-table' => Schema::rename('native_entitlement_policy_state', 'unqualified_native_policy_state'),
        'missing-user-history' => Schema::table('users', fn ($table) => $table->renameColumn('entitlement_revision', 'unqualified_entitlement_revision')),
        'missing-workspace-history' => Schema::table('workspaces', fn ($table) => $table->renameColumn('entitlement_revision', 'unqualified_entitlement_revision')),
        'missing-state' => DB::table('native_entitlement_policy_state')->where('id', 1)->delete(),
        'state-generation' => DB::table('native_entitlement_policy_state')->where('id', 1)->update(['writer_generation' => 0]),
        'invalid-operator-revision' => DB::table('native_entitlement_policy_state')->where('id', 1)->update(['operator_revision' => 0]),
        'invalid-global-revision' => DB::table('native_entitlement_policy_state')->where('id', 1)->update(['global_flag_revision' => 0]),
        'fingerprint' => DB::table('native_entitlement_policy_state')->where('id', 1)->update(['config_fingerprint' => str_repeat('0', 64)]),
        'qualified', 'default-off', 'unsupported-generation', 'string-generation', 'wrong-driver' => null,
        default => throw new RuntimeException('Unknown native capability scenario.'),
    };
    $result = NativeEntitlementInstallation::run('probe', $case);
} finally {
    match ($case) {
        'missing-table' => Schema::rename('unqualified_native_policy_state', 'native_entitlement_policy_state'),
        'missing-user-history' => Schema::table('users', fn ($table) => $table->renameColumn('unqualified_entitlement_revision', 'entitlement_revision')),
        'missing-workspace-history' => Schema::table('workspaces', fn ($table) => $table->renameColumn('unqualified_entitlement_revision', 'entitlement_revision')),
        default => null,
    };
    DB::table('native_entitlement_policy_state')->updateOrInsert(['id' => 1], (array) $state);
}
echo json_encode($result, JSON_THROW_ON_ERROR)."\n";
