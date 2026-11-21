<?php

use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\Forms\SubmissionFileObject;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\PreparedSubmissionFile;
use App\Service\Forms\Submissions\Files\SubmissionFileAccounting;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileErasure;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileLocalStore;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileState;
use App\Service\Storage\WorkspaceStorageService;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\SubmissionFiles;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    SubmissionFiles::configure();
    $this->fileRoot = config('submission-files.root');
});

afterEach(function () {
    expect(str_starts_with($this->fileRoot, storage_path('framework/testing/native-files-')))->toBeTrue();
    if (is_dir($this->fileRoot)) {
        File::deleteDirectory($this->fileRoot);
    }
});

it('prepares real inspected bytes under conservative durable pending accounting', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = app(SubmissionFileStaging::class)->prepare(
        $target->field('upload'),
        SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')),
    );
    $object = SubmissionFileObject::findOrFail($prepared->id);
    expect($object->state)->toBe(SubmissionFileState::Ready)
        ->and($object->bytes)->toBe(5)->and($object->digest)->toBe(hash('sha256', 'hello'))
        ->and(file_get_contents($this->fileRoot.'/'.$object->path))->toBe('hello')
        ->and($object->reserved_bytes)->toBe(1024)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(0)
        ->and(FormSubmissionFileDeletion::where('inventory_id', $object->id)->count())->toBe(1)
        ->and(DB::transactionLevel())->toBe(0);
    Queue::assertNothingPushed();
});

it('adopts once with a genuine native response CAS and a durable live reference', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $saved = SubmissionFiles::adopt($staging, $target, [$prepared]);
    expect($saved->submission_revision)->toBe($row->submission_revision + 1)
        ->and($saved->data['upload'])->toBe([$prepared->reference()])
        ->and(SubmissionFileObject::findOrFail($prepared->id)->state)->toBe(SubmissionFileState::Adopted)
        ->and(FormSubmissionFile::where('form_submission_id', $row->id)->count())->toBe(1)
        ->and(FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->exists())->toBeFalse()
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(0)
        ->and(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(5)
        ->and($workspace->fresh()->storage_used_bytes)->toBe(0);
});

it('creates only a genuinely new native response without an extra semantic revision', function () {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $saved = SubmissionFiles::adopt($staging, $target, [$prepared]);
    expect($saved->submission_revision)->toBe(1)
        ->and($saved->data['upload'])->toBe([$prepared->reference()])
        ->and(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(5);
});

it('rolls back response and accounting when a callback does not persist its adopted reference', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    expect(fn () => $staging->withPrepared(
        $target,
        [$prepared],
        fn ($scope, $form, $row, $adoption) => $adoption->attach($scope, $row, $target->field('upload'), $prepared),
    ))->toThrow(SubmissionFileException::class, 'submission_file_reference_required');
    expect(SubmissionFileObject::findOrFail($prepared->id)->state)->toBe(SubmissionFileState::Ready)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(0)
        ->and($row->fresh()->submission_revision)->toBe($row->submission_revision)
        ->and(FormSubmissionFile::count())->toBe(0);
});

it('does not turn an empty prepared batch into an authorization or CAS bypass', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $target = SubmissionFiles::target($actor, $form, $row);
    $staging = app(SubmissionFileStaging::class);
    expect($staging->withPrepared($target, [], fn ($scope, $form, $fresh) => $fresh->id))->toBe($row->id);
    $row->update(['data' => ['answer' => 'Concurrent']]);
    expect(fn () => $staging->withPrepared($target, [], fn () => throw new LogicException('Not reached')))
        ->toThrow(\App\Exceptions\SubmissionRevisionException::class);
});

it('denies a removed owner before creating storage even for an empty batch', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $target = SubmissionFiles::target($actor, $form, $row);
    $workspace->users()->detach($actor);
    expect(fn () => app(SubmissionFileStaging::class)->withPrepared($target, [], fn () => 'not reached'))
        ->toThrow(\Illuminate\Auth\Access\AuthorizationException::class)
        ->and(is_dir($this->fileRoot))->toBeFalse()
        ->and(SubmissionFileObject::count())->toBe(0);
});

it('does not strip token authority into a more privileged native owner user', function () {
    [$actor, , $form] = SubmissionFiles::fixture();
    $actor->withAccessToken(new \Laravel\Sanctum\TransientToken());
    expect(fn () => SubmissionFiles::target($actor, $form))->toThrow(
        SubmissionFileException::class,
        SubmissionFileFailure::InvalidIntent->value,
    );
});

it('rechecks a blocked canonical owner rather than trusting its earlier user object', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $target = SubmissionFiles::target($actor, $form, $row);
    $actor->update(['blocked_at' => now()]);
    expect(fn () => app(SubmissionFileStaging::class)->withPrepared($target, [], fn () => 'not reached'))
        ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class)
        ->and(is_dir($this->fileRoot))->toBeFalse();
});

it('requires every explicit operational limit and rejects unqualified backends', function (string $key, mixed $value) {
    [$actor, , $form] = SubmissionFiles::fixture();
    config([$key => $value]);
    expect(fn () => app(SubmissionFileStaging::class)->prepare(
        SubmissionFiles::target($actor, $form)->field('upload'),
        SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::Unavailable->value)
        ->and(is_dir($this->fileRoot))->toBeFalse()->and(SubmissionFileObject::count())->toBe(0);
})->with([
    ['submission-files.enabled', false],
    ['submission-files.backend', 's3'],
    ['submission-files.backend', 'nfs'],
    ['submission-files.backend', 'multi_node'],
    ['submission-files.limits.objects_per_write', null],
    ['submission-files.limits.workspace_pending_objects', 0],
    ['submission-files.limits.global_pending_objects', 'unlimited'],
    ['submission-files.limits.global_pending_bytes', null],
    ['submission-files.limits.object_bytes', 1024.5],
    ['submission-files.limits.adoption_seconds', -1],
    ['submission-files.limits.cleanup_seconds', 10],
]);

it('rejects forged cloned serialized and differently issued prepared handles', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $source = SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello'));
    $prepared = $staging->prepare($target->field('upload'), $source);
    $forged = new PreparedSubmissionFile(...get_object_vars($prepared));
    expect(fn () => $staging->withPrepared($target, [$forged], fn () => 'not reached'))->toThrow(SubmissionFileException::class)
        ->and(fn () => app(SubmissionFileStaging::class)->withPrepared($target, [$prepared], fn () => 'not reached'))->toThrow(SubmissionFileException::class)
        ->and(fn () => serialize($prepared))->toThrow(LogicException::class)
        ->and(fn () => clone $prepared)->toThrow(LogicException::class)
        ->and(fn () => serialize($target))->toThrow(LogicException::class)
        ->and(fn () => serialize($source))->toThrow(LogicException::class)
        ->and(fn () => json_encode($target, JSON_THROW_ON_ERROR))->toThrow(LogicException::class)
        ->and(fn () => json_encode($source, JSON_THROW_ON_ERROR))->toThrow(LogicException::class);
});

it('rejects a create target attached to an existing row and retains the pending charge', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    expect(fn () => $staging->withPrepared(
        $target,
        [$prepared],
        fn ($scope, $form, $fresh, $adoption) => $adoption->attach($scope, $row, $target->field('upload'), $prepared),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::InvalidIntent->value)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and(FormSubmissionFile::count())->toBe(0);
});

it('does not double charge repeated attachment in its one transaction', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $staging->withPrepared($target, [$prepared], function ($scope, $form, $fresh, $adoption) use ($target, $prepared): void {
        $first = $adoption->attach($scope, $fresh, $target->field('upload'), $prepared);
        expect($adoption->attach($scope, $fresh, $target->field('upload'), $prepared))->toBe($first);
        $fresh->update(['data' => [...$fresh->data, 'upload' => [$first->reference]]]);
    });
    expect(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(5)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(0)
        ->and(FormSubmissionFile::count())->toBe(1);
});

it('rechecks role, field, feature and quota changes rather than trusting preparation', function (string $change) {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    match ($change) {
        'role' => $workspace->users()->detach($actor),
        'field' => $form->update(['properties' => [['id' => 'answer', 'name' => 'Answer', 'type' => 'text']]]),
        'feature' => config(['plans.tiers.pro.features.file_upload' => false]),
        'quota' => config(['plans.tiers.pro.limits.workspace_storage_bytes' => 4]),
    };
    SubmissionFiles::adoptConfiguration();
    try {
        SubmissionFiles::adopt($staging, $target, [$prepared]);
        $this->fail('A stale prepared handle authorized changed native facts.');
    } catch (\Illuminate\Auth\Access\AuthorizationException | \App\Exceptions\FormRevisionException | \App\Exceptions\PlanLimitException | SubmissionFileException) {
        expect(SubmissionFileObject::findOrFail($prepared->id)->state)->toBe(SubmissionFileState::Ready)
            ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
            ->and(FormSubmissionFile::count())->toBe(0);
    }
})->with(['role', 'field', 'feature', 'quota']);

it('retains genuine committed files after downgrade without restaging or charging them', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $saved = SubmissionFiles::adopt($staging, $target, [$prepared]);
    config(['plans.tiers.pro.features.file_upload' => false, 'plans.tiers.pro.limits.workspace_storage_bytes' => 1]);
    SubmissionFiles::adoptConfiguration();
    $current = SubmissionFiles::target($actor, $form, $saved);
    $staging->withPrepared($current, [], fn ($scope, $form, $row) => $row->update([
        'data' => [...$row->data, 'answer' => 'Edited without a new file'],
    ]));
    expect($row->fresh()->data['upload'])->toBe([$prepared->reference()])
        ->and(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(5)
        ->and(SubmissionFileObject::count())->toBe(1);
});

it('rejects tampered actual bytes and inventory identities without releasing charges', function (string $tamper) {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $object = SubmissionFileObject::findOrFail($prepared->id);
    match ($tamper) {
        'bytes' => file_put_contents($this->fileRoot.'/'.$object->path, 'world'),
        'generation' => DB::table('submission_file_objects')->where('id', $object->id)->update(['generation' => (string) \Illuminate\Support\Str::uuid()]),
        'actor' => DB::table('submission_file_objects')->where('id', $object->id)->update(['actor_id' => $actor->id + 1000]),
    };
    expect(fn () => SubmissionFiles::adopt($staging, $target, [$prepared]))->toThrow(SubmissionFileException::class)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and($row->fresh()->submission_revision)->toBe($row->submission_revision);
})->with(['bytes', 'generation', 'actor']);

it('blocks admission at pending byte or count capacity without blocking expiry cleanup', function (string $limit) {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    config(['submission-files.limits.'.$limit => $limit === 'global_pending_bytes' ? 1024 : 1]);
    $staging = app(SubmissionFileStaging::class);
    $intent = SubmissionFiles::target($actor, $form)->field('upload');
    $makeSource = fn () => SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello'));
    $prepared = $staging->prepare($intent, $makeSource());
    expect(fn () => $staging->prepare($intent, $makeSource()))
        ->toThrow(SubmissionFileException::class, SubmissionFileFailure::Capacity->value);
    $this->travel(61)->seconds();
    config(['submission-files.enabled' => false]);
    $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->firstOrFail();
    (new \App\Jobs\Form\DeletePendingSubmissionFile($deletion->id))->handle();
    expect(SubmissionFileObject::findOrFail($prepared->id)->state)->toBe(SubmissionFileState::Erased)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(0)
        ->and(FormSubmissionFileDeletion::count())->toBe(0)
        ->and(DB::table('submission_file_capacity')->value('pending_bytes'))->toBe(0);
    $this->travelBack();
})->with(['global_pending_bytes', 'workspace_pending_objects']);

it('retains charge on unexpected objects and backpressures overdue cleanup', function () {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $intent = SubmissionFiles::target($actor, $form)->field('upload');
    $prepared = $staging->prepare($intent, SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')));
    $object = SubmissionFileObject::findOrFail($prepared->id);
    file_put_contents($this->fileRoot.'/'.dirname($object->path).'/unexpected', 'not an owned key');
    $this->travel(121)->seconds();
    $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->firstOrFail();
    expect(fn () => (new \App\Jobs\Form\DeletePendingSubmissionFile($deletion->id))->handle())
        ->toThrow(SubmissionFileException::class, SubmissionFileFailure::Tampered->value)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and($deletion->fresh()->attempts)->toBe(1)
        ->and(fn () => $staging->prepare($intent, SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello'))))
        ->toThrow(SubmissionFileException::class, SubmissionFileFailure::Backlog->value);
    $this->travelBack();
});

it('credits committed bytes only after the existing erasure ledger proves removal', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    SubmissionFiles::adopt($staging, $target, [$prepared]);
    DB::transaction(fn () => app(SubmissionFileErasure::class)->recordForSubmissionDeletion($row->fresh()));
    $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->firstOrFail();
    expect(fn () => app(SubmissionFileErasure::class)->execute($deletion->id))->toThrow(
        SubmissionFileException::class,
        SubmissionFileFailure::ReferenceRequired->value,
    );
    DB::table('form_submissions')->where('id', $row->id)->delete();
    app(SubmissionFileErasure::class)->execute($deletion->id);
    app(SubmissionFileErasure::class)->execute($deletion->id);
    expect(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(0)
        ->and(SubmissionFileObject::findOrFail($prepared->id)->state)->toBe(SubmissionFileState::Erased)
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
});

it('keeps managed accounting outside legacy recount and recovers after all parents disappear', function () {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    SubmissionFiles::adopt($staging, $target, [$prepared]);
    \Illuminate\Support\Facades\Storage::fake();
    expect(WorkspaceStorageService::recalculate($workspace))->toBe(0)
        ->and(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(5);
    app(\App\Service\Forms\DeleteFormSubmission::class)->deleteReviewed(
        $actor,
        $form,
        $form->definition_revision,
        [$row->id => $row->fresh()->submission_revision],
    );
    DB::transaction(function () use ($workspace, $actor): void {
        DB::table('workspaces')->where('id', $workspace->id)->delete();
        DB::table('users')->where('id', $actor->id)->delete();
    });
    $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->firstOrFail();
    $lateRoots = [];
    DB::connection()->beforeExecuting(function (string $sql) use (&$lateRoots): void {
        if (preg_match('/(?:from|update|into) ["`]?(?:users|workspaces|forms)["`]?(?:\\s|$)/i', $sql)) {
            $lateRoots[] = $sql;
        }
    });
    app(SubmissionFileErasure::class)->execute($deletion->id);
    expect($lateRoots)->toBe([])
        ->and(DB::table('submission_file_budgets')->where('workspace_id', $workspace->id)->value('committed_bytes'))->toBe(0)
        ->and(SubmissionFileObject::findOrFail($prepared->id)->state)->toBe(SubmissionFileState::Erased);
});

it('rejects component storage IO and reentry under genuine roots including afterCommit', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $store = new SubmissionFileLocalStore(SubmissionFileConfiguration::admission());
    $authorizer = app(\App\Service\Forms\Submissions\Files\SubmissionFileAuthorizer::class);
    SubmissionFileStripes::run($store, [$prepared->id], function ($stripes) use ($store, $prepared, $target, $authorizer): void {
        app(NativeEntitlementRoots::class)->run($authorizer->readSet($target), $authorizer->prefix($target), function (NativeEntitlementScope $scope) use ($stripes, $store, $prepared): void {
            expect($scope->transactionLevel())->toBeGreaterThan(0)
                ->and(fn () => $stripes->outsideRoots(fn () => null))->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value)
                ->and(fn () => $store->inspect($stripes, $prepared->id, $prepared->generation, 1024))->toThrow(SubmissionFileException::class);
        });
    });
    $afterCommit = false;
    $staging->withPrepared($target, [], function () use ($staging, $target, &$afterCommit): void {
        DB::afterCommit(function () use ($staging, $target, &$afterCommit): void {
            expect(DB::transactionLevel())->toBe(0)
                ->and(fn () => $staging->withPrepared($target, [], fn () => null))
                ->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
            $afterCommit = true;
        });
    });
    expect($afterCommit)->toBeTrue()
        ->and($staging->withPrepared($target, [], fn () => 'explicit publication phase'))->toBe('explicit publication phase');
});

it('does not accept an alternate root or replaced fixed lock inode as the same backend', function (string $change) {
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    if ($change === 'host') {
        config(['submission-files.host_id' => (string) \Illuminate\Support\Str::uuid()]);
    } else {
        rename($this->fileRoot.'/locks/0', $this->fileRoot.'/locks/0-original');
        touch($this->fileRoot.'/locks/0');
        chmod($this->fileRoot.'/locks/0', 0600);
    }
    expect(fn () => SubmissionFiles::adopt($staging, $target, [$prepared]))->toThrow(SubmissionFileException::class)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and(FormSubmissionFile::count())->toBe(0);
})->with(['host', 'lock']);

it('requires the actual active matching backend and complete stripe coverage for its accounting suffix', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = app(SubmissionFileStaging::class)->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $store = new SubmissionFileLocalStore(SubmissionFileConfiguration::admission());
    $authorizer = app(\App\Service\Forms\Submissions\Files\SubmissionFileAuthorizer::class);
    $accounting = app(SubmissionFileAccounting::class);
    $rooted = fn (Closure $work) => app(NativeEntitlementRoots::class)->run(
        $authorizer->readSet($target),
        $authorizer->prefix($target),
        $work,
    );
    $closed = SubmissionFileStripes::run($store, [$prepared->id], function ($stripes) use ($rooted, $accounting, $form, $prepared, $store) {
        $rooted(function ($scope) use ($accounting, $form, $prepared, $store, $stripes): void {
            expect(fn () => $accounting->live(
                $scope,
                $form->workspace_id,
                [$prepared->id],
                str_repeat('f', 64),
                $stripes,
                fn () => null,
            ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::InvalidState->value);
            $accounting->live($scope, $form->workspace_id, [$prepared->id], $store->binding, $stripes, function ($budget) use ($prepared): void {
                $object = $budget->object($prepared->id, $prepared->generation);
                expect(fn () => $budget->ready(clone $object, []))->toThrow(
                    SubmissionFileException::class,
                    SubmissionFileFailure::InvalidPrepared->value,
                );
            });
        });
        $stripes->outsideRoots(function () use ($rooted, $accounting, $form, $prepared, $store, $stripes): void {
            expect(fn () => $rooted(fn ($scope) => $accounting->live(
                $scope,
                $form->workspace_id,
                [$prepared->id],
                $store->binding,
                $stripes,
                fn () => null,
            )))->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
        });

        return $stripes;
    });
    expect(fn () => $rooted(fn ($scope) => $accounting->live(
        $scope,
        $form->workspace_id,
        [$prepared->id],
        $store->binding,
        $closed,
        fn () => null,
    )))->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
    SubmissionFileStripes::run($store, [], function ($stripes) use ($rooted, $accounting, $form, $prepared, $store): void {
        expect(fn () => $rooted(fn ($scope) => $accounting->live(
            $scope,
            $form->workspace_id,
            [$prepared->id],
            $store->binding,
            $stripes,
            fn () => null,
        )))->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
    });
});

it('refuses erasure through a symbolic link and retains its durable charge and intent', function () {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $prepared = app(SubmissionFileStaging::class)->prepare(
        SubmissionFiles::target($actor, $form)->field('upload'),
        SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')),
    );
    $object = SubmissionFileObject::findOrFail($prepared->id);
    $path = $this->fileRoot.'/'.$object->path;
    rename($path, $path.'.original');
    symlink($path.'.original', $path);
    $this->travel(61)->seconds();
    $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->sole();
    expect(fn () => app(SubmissionFileErasure::class)->execute($deletion->id))->toThrow(SubmissionFileException::class)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and(file_get_contents($path.'.original'))->toBe('hello')
        ->and($deletion->fresh())->not->toBeNull();
    $this->travelBack();
});

it('rejects a deletion tuple that does not match its exact immutable inventory facts', function (string $column, mixed $value) {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $prepared = app(SubmissionFileStaging::class)->prepare(
        SubmissionFiles::target($actor, $form)->field('upload'),
        SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')),
    );
    $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->sole();
    DB::table('form_submission_file_deletions')->where('id', $deletion->id)->update([$column => $value]);
    expect(fn () => app(SubmissionFileErasure::class)->execute($deletion->id))->toThrow(
        SubmissionFileException::class,
        SubmissionFileFailure::Tampered->value,
    )->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024);
})->with([
    ['inventory_generation', 'ffffffff-ffff-4fff-bfff-ffffffffffff'],
    ['workspace_id', 999999],
    ['path', 'objects/unrelated.bin'],
    ['disk', 's3'],
    ['inventory_cleanup_due_at', null],
]);

it('rejects mutable generation identity and batch overflow without consuming its candidates', function () {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form);
    $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $object = SubmissionFileObject::findOrFail($prepared->id);
    expect(fn () => $object->forceFill(['generation' => (string) \Illuminate\Support\Str::uuid()])->save())
        ->toThrow(SubmissionFileException::class, SubmissionFileFailure::InvalidState->value)
        ->and(fn () => $object->delete())->toThrow(LogicException::class)
        ->and(fn () => $staging->withPrepared($target, array_fill(0, 5, $prepared), fn () => null))->toThrow(SubmissionFileException::class)
        ->and(fn () => $staging->withPrepared($target, [$prepared, $prepared], fn () => null))->toThrow(SubmissionFileException::class)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024);
});

it('backpressures a lost erasure intent instead of silently admitting more untracked storage', function () {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $intent = SubmissionFiles::target($actor, $form)->field('upload');
    $prepared = $staging->prepare($intent, SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->delete();
    expect(fn () => $staging->prepare($intent, SubmissionFileSource::upload(
        UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    )))->toThrow(SubmissionFileException::class, SubmissionFileFailure::Backlog->value)
        ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and(SubmissionFileObject::count())->toBe(1);
});

it('does not treat a vetoed inventory, erasure intent or registry write as a successful transition', function (string $kind) {
    $model = match ($kind) {
        'inventory' => SubmissionFileObject::class,
        'intent' => FormSubmissionFileDeletion::class,
        'registry' => FormSubmissionFile::class,
    };
    [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    if ($kind !== 'registry') {
        \Illuminate\Support\Facades\Event::listen('eloquent.creating: '.$model, fn () => false);
        expect(fn () => $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
            UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
        )))->toThrow(SubmissionFileException::class)
            ->and(SubmissionFileObject::count())->toBe(0)
            ->and(DB::table('submission_file_capacity')->value('pending_bytes'))->toBe(0);
    } else {
        $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
            UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
        ));
        \Illuminate\Support\Facades\Event::listen('eloquent.creating: '.$model, fn () => false);
        expect(fn () => SubmissionFiles::adopt($staging, $target, [$prepared]))->toThrow(SubmissionFileException::class)
            ->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
            ->and(SubmissionFileObject::sole()->state)->toBe(SubmissionFileState::Ready);
    }
})->with(['inventory', 'intent', 'registry']);

it('reports an erasure deferral veto without releasing the pending charge', function () {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $prepared = app(SubmissionFileStaging::class)->prepare(
        SubmissionFiles::target($actor, $form)->field('upload'),
        SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')),
    );
    $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->sole();
    $deletion->update(['next_attempt_at' => now()]);
    \Illuminate\Support\Facades\Event::listen('eloquent.updating: '.FormSubmissionFileDeletion::class, fn () => false);
    expect(fn () => app(SubmissionFileErasure::class)->execute($deletion->id))->toThrow(
        SubmissionFileException::class,
        SubmissionFileFailure::InvalidState->value,
    )->and(WorkspaceStorageService::pendingBytes($workspace->id))->toBe(1024)
        ->and(SubmissionFileObject::findOrFail($prepared->id)->state)->toBe(SubmissionFileState::Ready)
        ->and($deletion->fresh())->not->toBeNull();
});
