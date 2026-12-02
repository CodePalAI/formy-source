<?php

use Symfony\Component\Process\Process;

$googleDeliveryGates = [
    'Drive receipts' => ['google_drive', 'delivery_receipts_enabled', 'GOOGLE_DRIVE_DELIVERY_RECEIPTS_ENABLED', 'google_drive_delivery_receipts_enabled'],
    'compatible workers' => ['sheets', 'compatible_workers', 'SHEETS_COMPATIBLE_WORKERS', 'sheets_compatible_workers'],
    'Sheets receipts' => ['sheets', 'receipts_enabled', 'SHEETS_RECEIPTS_ENABLED', 'sheets_receipts_enabled'],
    'column removal' => ['sheets', 'column_removal_enabled', 'SHEETS_COLUMN_REMOVAL_ENABLED', 'sheets_column_removal_enabled'],
    'Drive links' => ['sheets', 'drive_links_enabled', 'SHEETS_DRIVE_LINKS_ENABLED', 'sheets_drive_links_enabled'],
];

it('keeps each Google delivery gate opt-in at runtime and throughout deployment', function (string $config, string $key, string $environment, string $variable) {
    foreach ([[false, false], ['false', false], ['true', true]] as [$value, $expected]) {
        $process = new Process([
            PHP_BINARY,
            '-r',
            <<<'PHP'
            require 'vendor/autoload.php';
            $config = require 'config/'.$argv[1].'.php';
            echo json_encode($config[$argv[2]], JSON_THROW_ON_ERROR);
            PHP,
            $config,
            $key,
        ], base_path(), [$environment => $value]);
        $process->mustRun();

        expect(json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR))->toBe($expected);
    }

    $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));
    $client = file_get_contents(base_path('../infra/terraform/service_client.tf'));

    expect(preg_match('/variable "'.preg_quote($variable, '/').'" \{[^}]*default\s*=\s*false/s', $variables))->toBe(1)
        ->and($common)->toContain('{ name = "'.$environment.'", value = var.'.$variable.' ? "true" : "false" }')
        ->and($workflow)->toContain('TF_VAR_'.$variable.': ${{ vars.'.$environment." || 'false' }}")
        ->and($client)->not->toContain('name = "'.$environment.'"');
})->with($googleDeliveryGates);

it('uses the same Google delivery capability environment in all Laravel roles', function () {
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));

    foreach (['service_api.tf' => 'web', 'service_queue.tf' => 'queue', 'scheduler.tf' => 'scheduler'] as $file => $role) {
        $service = file_get_contents(base_path('../infra/terraform/'.$file));
        expect(preg_match('/api_environment_'.$role.'\s*=\s*concat\(local\.api_environment,/', $common))->toBe(1)
            ->and(preg_match('/environment\s*=\s*local\.api_environment_'.$role.'\b/', $service))->toBe(1);
    }
});
