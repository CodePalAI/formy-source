<?php

use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\ExportModule;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Support\Facades\Event;
use Tests\Helpers\McpOperations;

it('does not make a composed adapter ready on an unqualified database filesystem or fake event dispatcher', function () {
    McpOperations::configure(durable: true);
    app()->instance(OperationRegistry::class, OperationRegistry::application());
    app()->instance(OperationSchemaRegistry::class, OperationSchemaRegistry::application());
    $store = new EncryptedArtifactStore(Mockery::mock(Filesystem::class), app(Encrypter::class));
    $components = ExportModule::components(app(), $store);
    expect($components->tool->ready())->toBeFalse()
        ->and($components->metadata->ready())->toBeFalse();
    expect(fn () => app(OperationAdapters::class)->get('submissions.export'))->toThrow(\App\Service\Mcp\Operations\OperationException::class);
    Event::fake();
    expect(fn () => ExportLifecycleRegistration::install(app()))->toThrow(LogicException::class)
        ->and(ExportLifecycleRegistration::installed(app()))->toBeFalse();
});

it('refuses a different module and storage budget rather than silently weakening either bound', function () {
    $store = new EncryptedArtifactStore(Mockery::mock(Filesystem::class), app(Encrypter::class), new ExportLimits(fileBytes: 100));
    expect(fn () => ExportModule::components(app(), $store))->toThrow(LogicException::class);
});
