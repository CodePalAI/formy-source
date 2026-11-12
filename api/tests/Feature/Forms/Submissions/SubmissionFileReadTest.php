<?php

use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\SubmissionFileObject;
use App\Models\User;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileContent;
use App\Service\Forms\Submissions\Files\SubmissionFileDescriptor;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileLocalStore;
use App\Service\Forms\Submissions\Files\SubmissionFileReader;
use App\Service\Forms\Submissions\Files\SubmissionFileReference;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\NativeEntitlementRoots;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Support\Carbon;
use Tests\Helpers\SubmissionFiles;
use Tests\Helpers\SubmissionFileTestFilesystem;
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

it('reads real collected bytes through two independent native phases and returns closed metadata', function () {
    [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
    $phases = [];
    $reads = 0;
    Storage::swap(new SubmissionFileTestFilesystem(app(), function ($phase) use (&$reads) {
        if ($phase === 'read_open') {
            expect(DB::transactionLevel())->toBe(0)->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
            $reads++;
        }
    }));
    DB::listen(function ($query) use (&$phases) {
        if (str_contains($query->sql, 'from "submission_file_objects"') && app(NativeEntitlementRoots::class)->current() !== null) {
            $phases[] = app(NativeEntitlementRoots::class)->current();
        }
    });
    $reference = SubmissionFileReference::fromString($prepared->reference());
    $content = app(SubmissionFileReader::class)->readOwner($actor, $form, $row->id, 'upload', $reference);

    expect($content)->toBeInstanceOf(SubmissionFileContent::class)->and($content->body())->toBe('hello')
        ->and($reads)->toBe(1)->and($phases)->toHaveCount(2)->and($phases[0])->not->toBe($phases[1])
        ->and(get_object_vars($content))->toBe([])
        ->and(get_object_vars($content->descriptor()))->toBe([
            'reference' => $reference->value(), 'formId' => $form->id, 'submissionId' => $row->id,
            'fieldId' => 'upload', 'fileName' => 'proof.txt', 'mimeType' => 'text/plain', 'size' => 5,
        ])
        ->and(DB::transactionLevel())->toBe(0)->and(app(NativeEntitlementRoots::class)->current())->toBeNull()
        ->and($workspace->fresh()->storage_used_bytes)->toBe(0);
    expect(fn () => $phases[0]->assertOpen())->toThrow(\App\Service\Plans\EntitlementException::class);
    expect(fn () => serialize($content))->toThrow(LogicException::class);
    expect(fn () => json_encode($content, JSON_THROW_ON_ERROR))->toThrow(LogicException::class);
    expect(fn () => unserialize('O:'.strlen(SubmissionFileContent::class).':"'.SubmissionFileContent::class.'":0:{}'))
        ->toThrow(LogicException::class);
});

it('describes only an actually verified generation without exposing bytes or paths', function () {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    $descriptor = app(SubmissionFileReader::class)->describeOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    );
    expect($descriptor)->toBeInstanceOf(SubmissionFileDescriptor::class)
        ->and($descriptor->size)->toBe(5)->and($descriptor->fileName)->toBe('proof.txt');
    expect(fn () => $descriptor->fileName = 'replacement.txt')->toThrow(Error::class);
    file_put_contents($this->fileRoot.'/'.SubmissionFileLocalStore::key($prepared->id, $prepared->generation), 'other');
    expect(fn () => app(SubmissionFileReader::class)->describeOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::Tampered->value);
});

it('keeps exact native references distinct from similarly named legacy files', function () {
    [$actor, , $form] = SubmissionFiles::fixture();
    $id = (string) Str::uuid();
    $generation = (string) Str::uuid();
    foreach (["native-file:$id:$generation", 'native-file:'.strtoupper($id).':'.strtoupper($generation)] as $reference) {
        expect(SubmissionFileReference::fromString($reference)->value())->toBe($reference)
            ->and(app(SubmissionFilePathService::class)->fromData($form, ['upload' => [$reference]]))->toBe([]);
    }
    foreach (['native-file:report.txt', "native-file:$id:legacy.txt", "native-file:$id:$generation.txt"] as $name) {
        expect(fn () => SubmissionFileReference::fromString($name))->toThrow(SubmissionFileException::class)
            ->and(app(SubmissionFilePathService::class)->fromData($form, ['upload' => [$name]]))
            ->toBe(['forms/'.$form->id.'/submissions/'.$name]);
    }
});

it('rejects malformed reference shapes', function (string $reference) {
    expect(fn () => SubmissionFileReference::fromString($reference))->toThrow(
        SubmissionFileException::class,
        SubmissionFileFailure::InvalidIntent->value,
    );
})->with(['', 'https://example.test/file', 'native-file:a:b', 'native-file:a:b:c', '../private', "native-file:\0:a"]);

it('rejects token-bearing and noncanonical callers before reloading them', function (string $caller) {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    if ($caller === 'token') {
        $actor->withAccessToken(new \Laravel\Sanctum\TransientToken());
    } elseif ($caller === 'pat') {
        $actor->withAccessToken($actor->createToken('Rejected native file caller', ['*'])->accessToken);
    } elseif ($caller === 'subclass') {
        $actor = (new class () extends User {
        })->newFromBuilder($actor->getAttributes());
    } else {
        $actor = User::factory()->make(['id' => $actor->id]);
    }
    Storage::shouldReceive('build')->never();
    expect(fn () => app(SubmissionFileReader::class)->readOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::InvalidIntent->value);
})->with(['token', 'pat', 'subclass', 'unpersisted']);

it('does not use a warmed caller membership relation or lock a concealed foreign target', function () {
    [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
    $actor->load('workspaces');
    $workspace->users()->detach($actor);
    Storage::shouldReceive('build')->never();
    $roots = 0;
    DB::listen(function ($query) use (&$roots) {
        if (str_contains($query->sql, 'native_entitlement_policy_state')) {
            $roots++;
        }
    });
    expect(fn () => app(SubmissionFileReader::class)->readOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow(\Symfony\Component\HttpKernel\Exception\NotFoundHttpException::class)
        ->and($roots)->toBe(0);
});

it('requires native DB0 entry even for a compatible inherited scope', function (string $method, string $entry) {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    $read = fn () => app(SubmissionFileReader::class)->{$method}(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    );
    $work = fn () => expect($read)->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
    if ($entry === 'transaction') {
        DB::transaction($work);
    } elseif ($entry === 'stripe') {
        SubmissionFileStripes::run(
            new SubmissionFileLocalStore(SubmissionFileConfiguration::backend()),
            [$prepared->id],
            $work,
        );
    } else {
        app(NativeEntitlementRoots::class)->run(
            new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$form->workspace_id], [$form->id => $form->workspace_id]),
            [$actor->id],
            $work,
        );
    }
})->with(['describeOwner', 'readOwner'])->with(['transaction', 'native', 'stripe']);

it('rejects direct local reads inside roots outside the IO phase and after stripe release', function () {
    [$actor, , $form, , $prepared] = SubmissionFiles::collected();
    $reads = 0;
    Storage::swap(new SubmissionFileTestFilesystem(app(), function ($phase) use (&$reads) {
        if ($phase === 'read_open') {
            $reads++;
        }
    }));
    $store = new SubmissionFileLocalStore(SubmissionFileConfiguration::backend());
    $read = fn ($lease, $size = 5) => $store->read($lease, $prepared->id, $prepared->generation, $size, hash('sha256', 'hello'));
    $lease = SubmissionFileStripes::run($store, [$prepared->id], function ($lease) use ($actor, $form, $read) {
        expect(fn () => $read($lease))->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
        $lease->outsideRoots(function () use ($lease, $actor, $form, $read): void {
            app(NativeEntitlementRoots::class)->run(
                new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$form->workspace_id], [$form->id => $form->workspace_id]),
                [$actor->id],
                fn () => expect(fn () => $read($lease))->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value),
            );
            expect(fn () => $read($lease, SubmissionFileConfiguration::MAX_OBJECT_BYTES + 1))
                ->toThrow(SubmissionFileException::class, SubmissionFileFailure::Tampered->value);
        });

        return $lease;
    });
    expect(fn () => $read($lease))->toThrow(SubmissionFileException::class, SubmissionFileFailure::IoForbidden->value);
    expect($reads)->toBe(0);
});

it('allows a genuine readonly actor who is not one of the native dependent owners', function () {
    [, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
    $viewer = User::factory()->create();
    $workspace->users()->attach($viewer, ['role' => User::ROLE_READONLY]);
    $content = app(SubmissionFileReader::class)->readOwner(
        $viewer,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    );
    expect($content->body())->toBe('hello');
});

it('retains collected content across disabled admission and a real downgrade between phases', function (string $method) {
    config(['submission-files.limits.object_bytes' => 4096]);
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected(str_repeat('x', 2048));
    config(['submission-files.enabled' => false, 'submission-files.limits' => []]);
    $ran = 0;
    Storage::swap(new SubmissionFileTestFilesystem(app(), function ($phase) use ($actor, &$ran) {
        if ($phase !== 'read_open') {
            return;
        }
        $ran++;
        $actor->subscriptions()->firstOrFail()->update(['status' => 'canceled']);
    }));
    $result = app(SubmissionFileReader::class)->{$method}(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    );
    expect($ran)->toBe(1)
        ->and($result instanceof SubmissionFileContent ? $result->descriptor()->size : $result->size)->toBe(2048);
})->with(['describeOwner', 'readOwner']);

it('rechecks current ownership after bytes are opened without releasing a private buffer', function (string $change, string $method) {
    [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
    Storage::swap(new SubmissionFileTestFilesystem(app(), function ($phase) use ($actor, $workspace, $change) {
        if ($phase !== 'read_open') {
            return;
        }
        if ($change === 'blocked') {
            $actor->update(['blocked_at' => now()]);
        } else {
            $workspace->users()->detach($actor);
        }
    }));
    expect(fn () => app(SubmissionFileReader::class)->{$method}(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow($change === 'blocked'
        ? \Symfony\Component\HttpKernel\Exception\HttpException::class
        : \Illuminate\Auth\Access\AuthorizationException::class);
    expect(DB::transactionLevel())->toBe(0)->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
})->with(['blocked', 'membership'])->with(['describeOwner', 'readOwner']);

it('rechecks exact registry and immutable file facts instead of rebasing after IO', function (string $change) {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    Storage::swap(new SubmissionFileTestFilesystem(app(), function ($phase) use ($row, $prepared, $change) {
        if ($phase !== 'read_open') {
            return;
        }
        if ($change === 'registry') {
            FormSubmissionFile::where('form_submission_id', $row->id)->update(['workspace_id' => null]);
        } else {
            DB::table('submission_file_objects')->where('id', $prepared->id)->update(['name' => 'changed.txt']);
        }
    }));
    expect(fn () => app(SubmissionFileReader::class)->readOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::Tampered->value);
})->with(['registry', 'metadata']);

it('rejects replacement of its exact stripe identity during local IO', function (string $method) {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    $stripe = hexdec(substr(hash('sha256', $prepared->id), 0, 4)) % SubmissionFileConfiguration::STRIPES;
    $path = $this->fileRoot.'/locks/'.$stripe;
    Storage::swap(new SubmissionFileTestFilesystem(app(), function ($phase) use ($path) {
        if ($phase === 'read_open') {
            rename($path, $path.'.old');
            file_put_contents($path, '');
        }
    }));
    expect(fn () => app(SubmissionFileReader::class)->{$method}(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::Tampered->value);
})->with(['describeOwner', 'readOwner']);

it('conceals an inexact form row field generation or live reference before victim roots', function (string $change) {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    $field = 'upload';
    $reference = SubmissionFileReference::fromString($prepared->reference());
    if ($change === 'form') {
        [, , $form] = SubmissionFiles::fixture();
    } elseif ($change === 'row') {
        $row = $form->submissions()->create(['data' => ['upload' => [$reference->value()]], 'status' => 'completed']);
    } elseif ($change === 'field') {
        $field = 'answer';
    } elseif ($change === 'generation') {
        $reference = SubmissionFileReference::fromString('native-file:'.$prepared->id.':'.Str::uuid());
    } else {
        DB::table('form_submissions')->where('id', $row->id)->update(['data' => json_encode(['upload' => []])]);
    }
    Storage::shouldReceive('build')->never();
    $roots = 0;
    DB::listen(function ($query) use (&$roots) {
        if (str_contains($query->sql, 'native_entitlement_policy_state')) {
            $roots++;
        }
    });
    expect(fn () => app(SubmissionFileReader::class)->readOwner($actor, $form, $row->id, $field, $reference))
        ->toThrow($change === 'form' || $change === 'reference'
            ? \Symfony\Component\HttpKernel\Exception\NotFoundHttpException::class
            : \Illuminate\Database\Eloquent\ModelNotFoundException::class);
    expect($roots)->toBe(0);
})->with(['form', 'row', 'field', 'generation', 'reference']);

it('rejects damaged inventory storage and registry without changing any charge', function (string $change) {
    [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
    $object = SubmissionFileObject::findOrFail($prepared->id);
    $path = $this->fileRoot.'/'.$object->path;
    if ($change === 'missing') {
        unlink($path);
    } elseif ($change === 'bytes') {
        file_put_contents($path, 'other');
    } elseif ($change === 'hardlink') {
        link($path, $this->fileRoot.'/objects/test-hardlink.bin');
    } elseif ($change === 'symlink') {
        $copy = $this->fileRoot.'/objects/test-copy.bin';
        file_put_contents($copy, 'hello');
        unlink($path);
        symlink($copy, $path);
    } elseif ($change === 'registry') {
        FormSubmissionFile::where('form_submission_id', $row->id)->update(['path_hash' => str_repeat('0', 64)]);
    } else {
        $attributes = match ($change) {
            'backend' => ['backend_binding' => str_repeat('0', 64)],
            'disk' => ['disk' => 's3'],
            'charge' => ['charge' => 'pending'],
            'length' => ['bytes' => SubmissionFileConfiguration::MAX_OBJECT_BYTES + 1],
            'fractional_length' => ['bytes' => 5.5],
            'fractional_reservation' => ['reserved_bytes' => 1024.5],
            'header' => ['name' => "proof.txt\r\nX-Fake: true"],
        };
        DB::table('submission_file_objects')->where('id', $prepared->id)->update($attributes);
    }
    expect(fn () => app(SubmissionFileReader::class)->readOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow($change === 'registry' ? \Illuminate\Database\Eloquent\ModelNotFoundException::class : SubmissionFileException::class);
    expect(\App\Service\Storage\WorkspaceStorageService::managedCommittedBytes($workspace->id))->toBe(5);
})->with([
    'missing', 'bytes', 'hardlink', 'symlink', 'registry', 'backend', 'disk', 'charge',
    'length', 'fractional_length', 'fractional_reservation', 'header',
]);

it('retains owner-readable partial content and removed fields without requiring current upload eligibility', function () {
    [$actor, , $form] = SubmissionFiles::fixture();
    $row = $form->submissions()->create(['status' => 'partial', 'data' => ['answer' => 'Draft']]);
    $staging = app(\App\Service\Forms\Submissions\Files\SubmissionFileStaging::class);
    $target = SubmissionFiles::target($actor, $form, $row);
    $prepared = $staging->prepare($target->field('upload'), \App\Service\Forms\Submissions\Files\SubmissionFileSource::upload(
        \Illuminate\Http\UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ));
    $row = SubmissionFiles::adopt($staging, $target, [$prepared]);
    app(FormDefinitionOperations::class)->locked($actor, $form, $form->definition_revision, function ($locked): void {
        $locked->removed_properties = [$locked->properties[0]];
        $locked->properties = [$locked->properties[1]];
        $locked->enable_partial_submissions = false;
        $locked->save();
    });
    $actor->subscriptions()->firstOrFail()->update(['status' => 'canceled']);
    config(['submission-files.enabled' => false, 'submission-files.limits' => []]);
    $content = app(SubmissionFileReader::class)->readOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    );
    expect($content->body())->toBe('hello')->and($row->fresh()->status)->toBe('partial');
});

it('does not expire adopted data at the preparation deadline or pin unrelated answer revisions', function () {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    $staging = app(\App\Service\Forms\Submissions\Files\SubmissionFileStaging::class);
    $staging->withPrepared(SubmissionFiles::target($actor, $form, $row), [], function ($scope, $form, $fresh): void {
        $fresh->update(['data' => [...$fresh->data, 'answer' => 'Changed after collection']]);
    });
    expect($row->fresh()->submission_revision)->toBe($row->submission_revision + 1);
    $later = now()->addDays(2);
    Carbon::setTestNow($later);
    CarbonImmutable::setTestNow($later);
    try {
        expect(app(SubmissionFileReader::class)->readOwner(
            $actor,
            $form,
            $row->id,
            'upload',
            SubmissionFileReference::fromString($prepared->reference()),
        )->body())->toBe('hello');
    } finally {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
    }
});

it('never replays a started native callback after a prefix failure', function (int $failedPhase) {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    $phases = 0;
    DB::listen(function ($query) use (&$phases, $failedPhase) {
        if (str_contains($query->sql, 'from "submission_file_objects"') && app(NativeEntitlementRoots::class)->current() !== null
            && ++$phases === $failedPhase) {
            throw new EntitlementException(EntitlementFailure::PrefixChanged);
        }
    });
    expect(fn () => app(SubmissionFileReader::class)->readOwner(
        $actor,
        $form,
        $row->id,
        'upload',
        SubmissionFileReference::fromString($prepared->reference()),
    ))->toThrow(EntitlementException::class)->and($phases)->toBe($failedPhase);
    expect(DB::transactionLevel())->toBe(0)->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
})->with([1, 2]);

it('preserves the within-scope time fence at the final projection', function () {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    $actor->customer()->create(['paddle_id' => 'file-read-clock', 'trial_ends_at' => now()->addMinute()]);
    $phases = 0;
    DB::listen(function ($query) use (&$phases) {
        if (str_contains($query->sql, 'from "submission_file_objects"') && app(NativeEntitlementRoots::class)->current() !== null
            && ++$phases === 2) {
            $later = now()->addMinutes(2);
            Carbon::setTestNow($later);
            CarbonImmutable::setTestNow($later);
        }
    });
    try {
        expect(fn () => app(SubmissionFileReader::class)->readOwner(
            $actor,
            $form,
            $row->id,
            'upload',
            SubmissionFileReference::fromString($prepared->reference()),
        ))->toThrow(EntitlementException::class)->and($phases)->toBe(2);
    } finally {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
    }
});

it('serves verified bytes only through an actual authenticated test-only native HTTP composition', function () {
    [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
    Route::get('/__tests/native-file/{formId}/{rowId}/{reference}', function (Request $request, int $formId, int $rowId, string $reference) {
        $content = app(SubmissionFileReader::class)->readOwner(
            $request->user(),
            \App\Models\Forms\Form::findOrFail($formId),
            $rowId,
            'upload',
            SubmissionFileReference::fromString($reference),
        );

        return response($content->body(), 200, [
            'Content-Type' => $content->descriptor()->mimeType, 'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Disposition' => \App\Service\Storage\ContentDispositionBuilder::attachment($content->descriptor()->fileName),
        ]);
    })->middleware('auth');
    $url = '/__tests/native-file/'.$form->id.'/'.$row->id.'/'.$prepared->reference();
    $this->getJson($url)->assertUnauthorized();
    $token = auth()->login($actor);
    $this->withToken($token)->get($url)->assertOk()->assertContent('hello')
        ->assertHeader('Content-Type', 'text/plain; charset=UTF-8')
        ->assertHeader('X-Content-Type-Options', 'nosniff');
    $other = User::factory()->create();
    $this->withToken(auth()->login($other))->getJson($url)->assertNotFound();
});
