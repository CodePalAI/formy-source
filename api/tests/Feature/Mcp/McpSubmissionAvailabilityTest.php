<?php

use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Submissions\SubmissionReadModule;
use Illuminate\Support\Facades\DB;

it('keeps all submission adapters unavailable on SQLite even with schemas and a dedicated cursor key', function () {
    expect(DB::connection()->getPdo()->getAttribute(PDO::ATTR_DRIVER_NAME))->toBe('sqlite');
    app()->instance(OperationRegistry::class, OperationRegistry::application());
    app()->instance(OperationSchemaRegistry::class, OperationSchemaRegistry::application());
    app()->instance(CursorCodec::class, new CursorCodec(random_bytes(32), fn () => time()));
    $adapters = SubmissionReadModule::adapters(app());
    expect(array_map(fn ($adapter) => $adapter->operation()->value, $adapters))
        ->toBe(['submissions.query', 'submissions.detail', 'submissions.analytics']);
    foreach ($adapters as $adapter) {
        expect($adapter->ready())->toBeFalse();
    }
});

it('requires explicitly bound canonical registries before composing submission readers', function (string $registry) {
    expect(app()->bound($registry))->toBeTrue();
    app()->offsetUnset($registry);

    expect(fn () => SubmissionReadModule::adapters(app()))->toThrow(LogicException::class);
})->with([OperationRegistry::class, OperationSchemaRegistry::class]);
