<?php

use App\Service\Forms\Submissions\Files\CompletionReleaseFence;
use App\Service\Forms\Submissions\Files\CompletionReleaseManifest;
use App\Service\Forms\Submissions\Files\CompletionReleaseProof;
use App\Service\Forms\Submissions\Files\CompletionReleaseState;
use App\Service\Forms\Submissions\Files\CompletionWriteObservation;
use App\Service\Forms\Submissions\Files\SubmissionFileAdoption;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileLocalStore;
use App\Service\Forms\Submissions\Files\SubmissionFileReleaseReport;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Ramsey\Uuid\Uuid;
use Tests\Helpers\SubmissionFiles;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->cleanupEligible = false;
    $this->manualReleases = [];
    $this->extraRoots = [];
    SubmissionFiles::configure();
    $this->fileRoot = config('submission-files.root');
});

afterEach(function () {
    Str::createUuidsNormally();
    if (($this->cleanupEligible ?? false) !== true) {
        return;
    }
    SubmissionFileStripes::assertEntry();
    foreach ($this->manualReleases as $release) {
        expect($release)->toBeInstanceOf(SubmissionFileReleaseReport::class);
        expect($release->handles)->toHaveCount(1);
        expect($release->confirmed())->toBeTrue();
    }
    $roots = [$this->fileRoot, ...$this->extraRoots];
    foreach ($roots as $root) {
        expect(str_starts_with($root, storage_path('framework/testing/native-files-')))->toBeTrue();
        expect(is_link($root))->toBeFalse();
    }
    foreach ($roots as $root) {
        SubmissionFileStripes::assertEntry();
        if (is_dir($root)) {
            $removed = File::deleteDirectory($root);
            expect($removed)->toBeTrue();
        }
        clearstatcache(true, $root);
        expect(file_exists($root) || is_link($root))->toBeFalse();
    }
});

it('holds a real empty-file barrier until after commit and physical release', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row, ['answer' => 'Changed']);
    $fence = $staging->issueCompletionReleaseFence($target);
    expect($staging->completionReleaseDisposition($fence)->writeObservation)
        ->toBe(CompletionWriteObservation::CallbackNotEntered);
    expect(fn () => $staging->completionReleaseProof($fence))->toThrow(SubmissionFileException::class);
    $manifest = null;
    $afterCommit = false;
    $root = $this->fileRoot;

    $saved = $staging->withPrepared($target, [], function ($scope, $form, $current) use ($staging, $fence, &$manifest, &$afterCommit, $root) {
        expect(app(NativeEntitlementRoots::class)->current())->toBe($scope)->and(DB::transactionLevel())->toBe(1);
        $manifest = $staging->heldCompletionRelease($fence);
        expect($manifest->objectIds)->toBe([])->and($manifest->stripes)->toHaveCount(1);
        $lease = (new ReflectionProperty(SubmissionFileStripes::class, 'active'))->getValue();
        expect(fn () => $lease->assertHeld($fence->frameId))
            ->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
        expect(fn () => $staging->completionReleaseProof($fence))->toThrow(SubmissionFileException::class);
        DB::afterCommit(function () use ($staging, $fence, &$afterCommit, $manifest, $root): void {
            expect($staging->completionReleaseDisposition($fence)->writeObservation)
                ->toBe(CompletionWriteObservation::CommitObserved);
            expect(fn () => $staging->completionReleaseProof($fence))->toThrow(SubmissionFileException::class);
            $slot = count($this->manualReleases);
            $this->manualReleases[$slot] = null;
            $probe = fopen($root.'/locks/'.$manifest->stripes[0], 'r+b');
            try {
                expect(flock($probe, LOCK_EX | LOCK_NB))->toBeFalse();
            } finally {
                $release = SubmissionFileReleaseReport::close([$manifest->stripes[0] => $probe]);
                $this->manualReleases[$slot] = $release;
                expect($release->handles[0]->unlockSucceeded)->toBeTrue()
                    ->and($release->handles[0]->closeSucceeded)->toBeTrue()
                    ->and($release->confirmed())->toBeTrue();
            }
            $afterCommit = true;
        });
        $current->update(['data' => ['answer' => 'Changed']]);

        return $current->fresh();
    }, $fence);

    $proof = $staging->completionReleaseProof($fence);
    SubmissionFileStripes::assertReleaseProof($proof, $manifest);
    $disposition = $staging->completionReleaseDisposition($fence);
    expect($saved->submission_revision)->toBe($row->submission_revision + 1)
        ->and($afterCommit)->toBeTrue()->and($proof->recovered)->toBeFalse()
        ->and($proof->release->handles)->toHaveCount(1)
        ->and($proof->release->handles[0]->confirmed())->toBeTrue()
        ->and($disposition->releaseState)->toBe(CompletionReleaseState::Released)
        ->and($disposition->callbackReturned)->toBeTrue()->and($disposition->rootedWriteReturned)->toBeTrue()
        ->and($disposition->invocationEnded)->toBeTrue()
        ->and(DB::transactionLevel())->toBe(0)->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    expect(fn () => $staging->heldCompletionRelease($fence))->toThrow(SubmissionFileException::class);
    $this->cleanupEligible = true;
});

it('deduplicates a coincident coordination coordinate in the actual sorted file cohort', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $fenceId = 'cb2e1589-7370-4f15-989b-9726fbb9f7d0';
    $coordinate = CompletionReleaseManifest::coordinate($fenceId, $target->binding());
    $same = null;
    $other = null;
    for ($i = 1; $i <= 4096 && ($same === null || $other === null); $i++) {
        $candidate = sprintf('00000000-0000-4000-8000-%012x', $i);
        $stripe = hexdec(substr(hash('sha256', $candidate), 0, 4)) % SubmissionFileConfiguration::STRIPES;
        if ($stripe === $coordinate) {
            $same ??= $candidate;
        } else {
            $other ??= $candidate;
        }
    }
    expect($same)->not->toBeNull()->and($other)->not->toBeNull();
    $sequence = [$other, '9a6497a4-b4d0-4d49-b8ce-f0c405b8ecfb', $same, 'faed13cf-d5e5-47da-809c-8236b1e00c90', $fenceId];
    Str::createUuidsUsing(function () use (&$sequence) {
        $value = array_shift($sequence) ?? throw new LogicException('Unexpected fixture UUID request.');

        return Uuid::fromString($value);
    });
    try {
        $files = [
            $staging->prepare($target->field('upload'), SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('one.txt', 'one'))),
            $staging->prepare($target->field('upload'), SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('two.txt', 'two'))),
        ];
        $fence = $staging->issueCompletionReleaseFence($target);
    } finally {
        Str::createUuidsNormally();
    }
    $manifest = null;
    $staging->withPrepared($target, $files, function ($scope, $form, $current, SubmissionFileAdoption $adoption) use ($staging, $fence, $target, $files, &$manifest): void {
        $manifest = $staging->heldCompletionRelease($fence);
        foreach ($files as $file) {
            $adoption->attach($scope, $current, $target->field('upload'), $file);
        }
        $current->update(['data' => ['upload' => array_map(fn ($file) => $file->reference(), $files)]]);
    }, $fence);
    $expectedIds = [$same, $other];
    sort($expectedIds, SORT_STRING);
    expect($manifest->objectIds)->toBe($expectedIds)
        ->and($manifest->stripes)->toHaveCount(2)
        ->and($manifest->stripes)->toBe(CompletionReleaseManifest::coordinates($fenceId, $target->binding(), $expectedIds))
        ->and(array_map(fn ($entry) => $entry->stripe, $staging->completionReleaseProof($fence)->release->handles))
        ->toBe(array_reverse($manifest->stripes));
    $this->cleanupEligible = true;
});

it('rejects forged foreign mismatched and already consumed fences without a second callback', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $foreign = app()->build(SubmissionFileStaging::class);
    expect($foreign)->not->toBe($staging);
    $target = SubmissionFiles::target($actor, $form, $row);
    $fence = $staging->issueCompletionReleaseFence($target);
    $forged = new CompletionReleaseFence($staging, $fence->frameId, $fence->targetBinding);
    $otherTarget = SubmissionFiles::target($actor, $form, $row);
    $calls = 0;
    $work = function () use (&$calls): void {
        $calls++;
    };
    expect(fn () => $staging->withPrepared($target, [], $work, $forged))->toThrow(SubmissionFileException::class)
        ->and(fn () => $foreign->withPrepared($target, [], $work, $fence))->toThrow(SubmissionFileException::class)
        ->and(fn () => $staging->withPrepared($otherTarget, [], $work, $fence))->toThrow(SubmissionFileException::class);
    expect($calls)->toBe(0);
    $staging->withPrepared($target, [], $work, $fence);
    expect(fn () => $staging->withPrepared($target, [], $work, $fence))->toThrow(SubmissionFileException::class);
    expect($calls)->toBe(1);
    $this->cleanupEligible = true;
});

it('does not label callback return or absence of a commit observation as a database commit', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $fence = $staging->issueCompletionReleaseFence($target);
    expect(fn () => $staging->withPrepared($target, [], function ($scope, $form, $current) {
        $current->update(['data' => ['answer' => 'Must roll back']]);
        throw new RuntimeException('Deliberate callback failure.');
    }, $fence))->toThrow(RuntimeException::class, 'Deliberate callback failure.');
    $observed = $staging->completionReleaseDisposition($fence);
    expect($observed->writeObservation)->toBe(CompletionWriteObservation::CommitUnconfirmed)
        ->and($observed->callbackReturned)->toBeFalse()->and($observed->rootedWriteReturned)->toBeFalse()
        ->and($observed->releaseState)->toBe(CompletionReleaseState::Released)
        ->and($row->fresh()->data)->toBe($row->data);
    DB::transaction(static fn () => null);
    expect($staging->completionReleaseDisposition($fence)->writeObservation)
        ->toBe(CompletionWriteObservation::CommitUnconfirmed);
    SubmissionFileStripes::assertReleaseProof($staging->completionReleaseProof($fence), $observed->manifest);
    $this->cleanupEligible = true;
});

it('keeps a positive commit observation when a later afterCommit callback fails', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $fence = $staging->issueCompletionReleaseFence($target);
    expect(fn () => $staging->withPrepared($target, [], function ($scope, $form, $current): void {
        $current->update(['data' => ['answer' => 'Committed']]);
        DB::afterCommit(static function (): void {
            throw new RuntimeException('Deliberate post-commit failure.');
        });
    }, $fence))->toThrow(RuntimeException::class, 'Deliberate post-commit failure.');
    $observed = $staging->completionReleaseDisposition($fence);
    expect($observed->writeObservation)->toBe(CompletionWriteObservation::CommitObserved)
        ->and($observed->callbackReturned)->toBeTrue()->and($observed->rootedWriteReturned)->toBeFalse()
        ->and($row->fresh()->data['answer'])->toBe('Committed');
    $this->cleanupEligible = true;
});

it('recovers only by opening the same backend and really acquiring and releasing its complete union', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $fence = $staging->issueCompletionReleaseFence($target);
    $staging->withPrepared($target, [], static fn () => null, $fence);
    $manifest = $staging->completionReleaseProof($fence)->manifest;
    $record = array_reverse($manifest->record(), true);
    $restored = CompletionReleaseManifest::fromRecord($record);
    expect($restored->binding())->toBe($manifest->binding());
    $store = SubmissionFileLocalStore::openExisting(SubmissionFileConfiguration::backend(), $restored->backend);
    expect($store->coordinationOnly())->toBeTrue()
        ->and((new ReflectionProperty(SubmissionFileLocalStore::class, 'disk'))->isInitialized($store))->toBeFalse();
    expect(fn () => SubmissionFileStripes::run($store, [], static fn () => null))->toThrow(SubmissionFileException::class);
    $proof = SubmissionFileStripes::recover($restored);
    SubmissionFileStripes::assertReleaseProof($proof, $manifest);
    expect($proof->recovered)->toBeTrue()
        ->and(array_map(fn ($entry) => $entry->stripe, $proof->release->handles))->toBe(array_reverse($manifest->stripes))
        ->and($proof->release->confirmed())->toBeTrue();
    $copy = new CompletionReleaseProof($manifest, true, $proof->release);
    expect(fn () => SubmissionFileStripes::assertReleaseProof($copy, $manifest))->toThrow(SubmissionFileException::class);
    expect(fn () => serialize($proof))->toThrow(LogicException::class)
        ->and(fn () => json_encode($proof, JSON_THROW_ON_ERROR))->toThrow(LogicException::class)
        ->and(fn () => clone $proof)->toThrow(LogicException::class);
    $this->cleanupEligible = true;
});

it('never creates repairs or chmods a missing or altered recovery backend', function (string $change) {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $fence = $staging->issueCompletionReleaseFence($target);
    $staging->withPrepared($target, [], static fn () => null, $fence);
    $manifest = $staging->completionReleaseProof($fence)->manifest;
    $path = $this->fileRoot;
    if (in_array($change, ['root', 'swapped_root'], true)) {
        $moved = $path.'-moved';
        expect(rename($path, $moved))->toBeTrue();
        $this->extraRoots[] = $moved;
        if ($change === 'swapped_root') {
            expect(mkdir($path, 0700))->toBeTrue();
        }
    } elseif ($change === 'marker' || $change === 'stripe') {
        $path .= $change === 'marker' ? '/locks/initialized' : '/locks/'.$manifest->stripes[0];
        expect(unlink($path))->toBeTrue();
    } elseif ($change === 'mode') {
        $path .= '/locks/'.$manifest->stripes[0];
        expect(chmod($path, 0644))->toBeTrue();
    } elseif ($change === 'swapped_marker') {
        expect(mkdir($path.'/objects', 0700))->toBeTrue();
        expect(rename($path.'/locks/initialized', $path.'/objects/old-initialized'))->toBeTrue();
        $path .= '/locks/initialized';
        expect(touch($path))->toBeTrue()->and(chmod($path, 0600))->toBeTrue();
    } else {
        $moved = $path.'-old-locks';
        expect(rename($path.'/locks', $moved))->toBeTrue();
        $this->extraRoots[] = $moved;
        expect(mkdir($path.'/locks', 0700))->toBeTrue();
        foreach ([...range(0, SubmissionFileConfiguration::STRIPES - 1), 'initialized'] as $name) {
            expect(rename($moved.'/'.$name, $path.'/locks/'.$name))->toBeTrue();
        }
        $path .= '/locks';
    }
    $unchangedMetadata = static fn ($stat) => $stat === false ? false : array_intersect_key(
        $stat, array_flip(['dev', 'ino', 'mode', 'nlink', 'uid', 'gid', 'size', 'mtime', 'ctime']),
    );
    clearstatcache(true, $path);
    $before = $unchangedMetadata(@lstat($path));
    expect(fn () => SubmissionFileStripes::recover($manifest))->toThrow(SubmissionFileException::class);
    clearstatcache(true, $path);
    expect($unchangedMetadata(@lstat($path)))->toBe($before);
    if (in_array($change, ['root', 'marker', 'stripe'], true)) {
        expect(@lstat($path))->toBeFalse();
    }
    if ($change === 'swapped_root') {
        expect(scandir($path))->toBe(['.', '..']);
    }
    $this->cleanupEligible = true;
})->with(['root', 'marker', 'stripe', 'mode', 'swapped_root', 'swapped_marker', 'swapped_locks']);

it('cannot recover through a still-held recorded inode or use a coordination opener for file IO', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $fence = $staging->issueCompletionReleaseFence($target);
    $staging->withPrepared($target, [], static fn () => null, $fence);
    $manifest = $staging->completionReleaseProof($fence)->manifest;
    $path = $this->fileRoot.'/locks/'.$manifest->stripes[0];
    $heldSlot = count($this->manualReleases);
    $this->manualReleases[$heldSlot] = null;
    $held = fopen($path, 'r+b');
    try {
        expect(flock($held, LOCK_EX | LOCK_NB))->toBeTrue();
        expect(fn () => SubmissionFileStripes::recover($manifest))
            ->toThrow(SubmissionFileException::class, SubmissionFileFailure::Busy->value);
        $contenderSlot = count($this->manualReleases);
        $this->manualReleases[$contenderSlot] = null;
        $contender = fopen($path, 'r+b');
        try {
            expect(flock($contender, LOCK_EX | LOCK_NB))->toBeFalse();
        } finally {
            $release = SubmissionFileReleaseReport::close([$manifest->stripes[0] => $contender]);
            $this->manualReleases[$contenderSlot] = $release;
            expect($release->handles[0]->unlockSucceeded)->toBeTrue()
                ->and($release->handles[0]->closeSucceeded)->toBeTrue()
                ->and($release->confirmed())->toBeTrue();
        }
    } finally {
        $release = SubmissionFileReleaseReport::close([$manifest->stripes[0] => $held]);
        $this->manualReleases[$heldSlot] = $release;
        expect($release->handles[0]->unlockSucceeded)->toBeTrue()
            ->and($release->handles[0]->closeSucceeded)->toBeTrue()
            ->and($release->confirmed())->toBeTrue();
    }
    $coordination = SubmissionFileLocalStore::openExisting(SubmissionFileConfiguration::backend(), $manifest->backend);
    $ordinary = new SubmissionFileLocalStore(SubmissionFileConfiguration::admission());
    $id = 'b16f3261-9cf0-41df-8131-59df38775390';
    $generation = '3d028c92-a7b4-4c7a-87f6-5c0a0d205a34';
    SubmissionFileStripes::run($ordinary, [$id], function ($lease) use ($coordination, $id, $generation): void {
        $lease->outsideRoots(function () use ($coordination, $lease, $id, $generation): void {
            expect(fn () => $coordination->write($lease, $id, $generation, 'forbidden'))
                ->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
        });
    });
    expect(is_dir($this->fileRoot.'/objects'))->toBeFalse();
    $proof = SubmissionFileStripes::recover($manifest);
    SubmissionFileStripes::assertReleaseProof($proof, $manifest);
    $this->cleanupEligible = true;
});

it('rejects a free replacement stripe while the recorded old inode is still genuinely locked', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $file = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'body')));
    $fence = $staging->issueCompletionReleaseFence($target);
    $staging->withPrepared($target, [$file], function ($scope, $form, $current, SubmissionFileAdoption $adoption) use ($target, $file): void {
        $adoption->attach($scope, $current, $target->field('upload'), $file);
        $current->update(['data' => ['upload' => [$file->reference()]]]);
    }, $fence);
    $manifest = $staging->completionReleaseProof($fence)->manifest;
    $stripe = hexdec(substr(hash('sha256', $file->id), 0, 4)) % SubmissionFileConfiguration::STRIPES;
    $path = $this->fileRoot.'/locks/'.$stripe;
    $retained = $this->fileRoot.'/objects/held-stripe-original';
    $oldSlot = count($this->manualReleases);
    $this->manualReleases[$oldSlot] = null;
    $old = fopen($path, 'r+b');
    try {
        expect(flock($old, LOCK_EX | LOCK_NB))->toBeTrue();
        $identity = fstat($old);
        expect([$identity['dev'], $identity['ino']])->toBe(array_slice($manifest->backend->stripes[$stripe], 0, 2));
        expect(rename($path, $retained))->toBeTrue();
        expect(touch($path))->toBeTrue()->and(chmod($path, 0600))->toBeTrue();
        $replacementSlot = count($this->manualReleases);
        $this->manualReleases[$replacementSlot] = null;
        $replacement = fopen($path, 'r+b');
        try {
            expect(flock($replacement, LOCK_EX | LOCK_NB))->toBeTrue();
        } finally {
            $release = SubmissionFileReleaseReport::close([$stripe => $replacement]);
            $this->manualReleases[$replacementSlot] = $release;
            expect($release->handles[0]->unlockSucceeded)->toBeTrue()
                ->and($release->handles[0]->closeSucceeded)->toBeTrue()
                ->and($release->confirmed())->toBeTrue();
        }
        expect(fn () => SubmissionFileStripes::recover($manifest))
            ->toThrow(SubmissionFileException::class, SubmissionFileFailure::Tampered->value);
        $contenderSlot = count($this->manualReleases);
        $this->manualReleases[$contenderSlot] = null;
        $contender = fopen($retained, 'r+b');
        try {
            expect(flock($contender, LOCK_EX | LOCK_NB))->toBeFalse();
        } finally {
            $release = SubmissionFileReleaseReport::close([$stripe => $contender]);
            $this->manualReleases[$contenderSlot] = $release;
            expect($release->handles[0]->unlockSucceeded)->toBeTrue()
                ->and($release->handles[0]->closeSucceeded)->toBeTrue()
                ->and($release->confirmed())->toBeTrue();
        }
        $current = lstat($path);
        expect([$current['dev'], $current['ino']])->not->toBe([$identity['dev'], $identity['ino']]);
    } finally {
        $release = SubmissionFileReleaseReport::close([$stripe => $old]);
        $this->manualReleases[$oldSlot] = $release;
        expect($release->handles[0]->unlockSucceeded)->toBeTrue()
            ->and($release->handles[0]->closeSucceeded)->toBeTrue()
            ->and($release->confirmed())->toBeTrue();
    }
    $this->cleanupEligible = true;
});

it('preserves legacy three-argument callers and rejects malformed recorded unions', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    $staging = app(SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    expect($staging->withPrepared($target, [], static fn () => 'legacy'))->toBe('legacy');
    $fence = $staging->issueCompletionReleaseFence($target);
    $staging->withPrepared($target, [], static fn () => null, $fence);
    $record = $staging->completionReleaseProof($fence)->manifest->record();
    $missingBarrier = $record;
    $missingBarrier['stripes'] = [];
    $extra = $record;
    $extra['permission'] = 'read';
    $wrongVersion = $record;
    $wrongVersion['version'] = '1';
    foreach ([$missingBarrier, $extra, $wrongVersion] as $invalid) {
        expect(fn () => CompletionReleaseManifest::fromRecord($invalid))->toThrow(SubmissionFileException::class);
    }
    $valid = $staging->completionReleaseProof($fence)->manifest;
    $forged = (new ReflectionClass(CompletionReleaseManifest::class))->newInstanceWithoutConstructor();
    foreach (get_object_vars($valid) as $name => $value) {
        (new ReflectionProperty(CompletionReleaseManifest::class, $name))->setValue($forged, $name === 'stripes' ? [] : $value);
    }
    expect(fn () => SubmissionFileStripes::recover($forged))
        ->toThrow(SubmissionFileException::class, SubmissionFileFailure::Tampered->value);
    $this->cleanupEligible = true;
});
