<?php

use App\Models\Forms\FormSubmission;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Mcp\Artifacts\ArtifactMaintenance;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\StoredOperation;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    Http::preventStrayRequests();
    Queue::fake();
});

it('keeps cleanup installed without opening an unconfigured store when nothing is retained', function () {
    config(['mcp.formy.enabled' => false, 'mcp.formy.oauth.enabled' => false, 'mcp.formy.artifacts.enabled' => false]);
    expect(ExportLifecycleRegistration::installed(app()))->toBeTrue()
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();

    $this->artisan('mcp:artifacts:maintain')->expectsOutput('{"sources":0,"artifacts":0}')->assertSuccessful();
    expect(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
    Http::assertNothingSent();
    Queue::assertNothingPushed();
});

it('rejects invalid maintenance limits before any cleanup or store resolution', function (string $limit) {
    $this->artisan('mcp:artifacts:maintain', ['--limit' => $limit])
        ->expectsOutput('The limit must be an integer from 1 to 100.')
        ->assertExitCode(2);
    expect(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
})->with(['0', '101', '-1', '1.5', '01', '1000', 'invalid', ' 1', '']);

it('rejects maintenance under existing native locks before resolving physical storage', function () {
    DB::beginTransaction();
    try {
        expect(fn () => Artisan::call('mcp:artifacts:maintain'))->toThrow(McpPrivateExecutionFailure::class)
            ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
    } finally {
        DB::rollBack();
    }
});

it('preserves strict transaction and batch entry guards for both connection cleanup reasons', function (string $method) {
    $store = new EncryptedArtifactStore(Mockery::mock(Filesystem::class), app('encrypter'));
    $maintenance = new ArtifactMaintenance(
        app(OperationMaintenance::class),
        $store,
        app(McpCredentialValidator::class),
        app(StoredOperation::class),
    );
    $id = 'f0c32c46-11ad-434f-88fd-23e7fb290a1a';
    $reject = function (Closure $work, OperationFailure $expected): void {
        try {
            $work();
            $this->fail('Invalid cleanup entry must not be accepted.');
        } catch (OperationException $failure) {
            expect($failure->failure)->toBe($expected);
        }
    };
    foreach ([0, 101] as $limit) {
        $reject(fn () => $maintenance->{$method}($id, $limit), OperationFailure::InvalidInput);
    }
    $reject(fn () => $maintenance->{$method}('not-a-connection'), OperationFailure::InvalidState);
    DB::transaction(function () use ($maintenance, $method, $id, $reject): void {
        $reject(fn () => $maintenance->{$method}($id), OperationFailure::InvalidState);
    });
    expect(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
})->with(['revokedConnection', 'supersededConsent']);

it('runs genuine unrelated native erasure without resolving artifact maintenance or storage', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create(['status' => 'completed', 'data' => []]);
    $resolutions = 0;
    $sourceChecks = 0;
    app()->bind(ArtifactMaintenance::class, function () use (&$resolutions): never {
        $resolutions++;
        throw new LogicException('Unrelated native erasure must not need an artifact store.');
    });
    DB::connection()->beforeExecuting(function (string $query) use (&$sourceChecks): void {
        if (str_contains($query, 'mcp_export_sources')) {
            $sourceChecks++;
        }
    });
    expect(app(DeleteFormSubmission::class)->deleteReviewed(
        $user,
        $form,
        $form->definition_revision,
        [$submission->id => $submission->submission_revision],
    ))->toBe([$submission->id])
        ->and(FormSubmission::find($submission->id))->toBeNull()
        ->and($sourceChecks)->toBeGreaterThan(0)
        ->and($resolutions)->toBe(0)
        ->and(DB::transactionLevel())->toBe(0)
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
});
