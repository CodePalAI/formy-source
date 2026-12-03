<?php

uses(Tests\TestCase::class);

it('keeps evidence on the application default disk that production sets through FILESYSTEM_DRIVER', function () {
    $original = \Illuminate\Support\Env::getRepository();
    $property = new ReflectionProperty(\Illuminate\Support\Env::class, 'repository');
    $env = \Dotenv\Repository\RepositoryBuilder::createWithNoAdapters()
        ->addAdapter(\Dotenv\Repository\Adapter\ArrayAdapter::class)
        ->make();
    $property->setValue(null, $env);

    try {
        $env->set('FILESYSTEM_DRIVER', 's3');
        $production = require config_path('evidence.php');
        expect($production['storage_disk'])->toBe('s3')
            ->and($production['staging_disk'])->toBe('s3');

        $env->set('FORMY_EVIDENCE_STORAGE_DISK', 'evidence');
        $explicit = require config_path('evidence.php');
        expect($explicit['storage_disk'])->toBe('evidence')
            ->and($explicit['staging_disk'])->toBe('evidence');

        $env->clear('FORMY_EVIDENCE_STORAGE_DISK');
        $env->clear('FILESYSTEM_DRIVER');
        $env->set('FILESYSTEM_DISK', 'self-hosted');
        $selfHosted = require config_path('evidence.php');
        expect($selfHosted['storage_disk'])->toBe('self-hosted')
            ->and($selfHosted['staging_disk'])->toBe('self-hosted');

        $env->clear('FILESYSTEM_DISK');
        $bare = require config_path('evidence.php');
        expect($bare['storage_disk'])->toBe('local')
            ->and($bare['staging_disk'])->toBe('local');
    } finally {
        $property->setValue(null, $original);
    }
});
