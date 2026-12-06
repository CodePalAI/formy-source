<?php

use App\Http\Controllers\Content\FileUploadController;
use App\Models\Forms\SubmissionFileObject;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Service\Forms\Submissions\Files\PublicSubmissionFileAuthority;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileState;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\TemporaryUploadService;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\SubmissionFileHttpConsumer;
use Tests\Helpers\SubmissionFiles;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    SubmissionFiles::configure();
    $this->fileRoot = config('submission-files.root');
    Storage::fake();
    config(['filesystems.disks.local.root' => Storage::disk('local')->path('')]);
    $this->consumer = new SubmissionFileHttpConsumer();
    app()->instance(FileUploadController::class, $this->consumer);
});

afterEach(function () {
    expect(str_starts_with($this->fileRoot, storage_path('framework/testing/native-files-')))->toBeTrue();
    if (is_dir($this->fileRoot)) {
        File::deleteDirectory($this->fileRoot);
    }
});

it('uses an actual current public HTTP request and rechecks its fresh native field authority', function () {
    [, , $form] = SubmissionFiles::fixture();
    $this->post(route('forms.upload-file', $form->slug), [
        'field_id' => 'upload', 'expected_form_revision' => $form->definition_revision,
        'file' => UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
        'answers' => json_encode(['answer' => 'Reviewed answer']),
    ], ['Accept' => 'application/json'])->assertCreated()->assertJsonPath('submission_revision', 1);
    expect(SubmissionFileObject::sole()->state)->toBe(SubmissionFileState::Adopted);
    $bound = app('request');
    expect(fn () => PublicSubmissionFileAuthority::fromRequest(clone $bound))
        ->toThrow(SubmissionFileException::class, SubmissionFileFailure::InvalidIntent->value);
    $bound->headers->set('If-Match', 'changed');
    expect(fn () => $this->consumer->authority->assertCurrent())->toThrow(SubmissionFileException::class);
    app()->instance('request', Request::create('/api/forms/'.$form->slug.'/upload-file', 'POST'));
    expect(fn () => $this->consumer->authority->assertCurrent())->toThrow(SubmissionFileException::class);
});

it('does not use a logged-in owner password bypass for the public branch', function () {
    [$actor, , $form] = SubmissionFiles::fixture();
    $form->update(['password' => 'local-secret']);
    $form->refresh();
    $this->actingAs($actor);
    $data = [
        'field_id' => 'upload', 'expected_form_revision' => $form->definition_revision,
        'file' => UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ];
    $this->post(route('forms.upload-file', $form->slug), $data, ['Accept' => 'application/json'])->assertForbidden();
    expect(is_dir($this->fileRoot))->toBeFalse();
    $this->post(route('forms.upload-file', $form->slug), $data, [
        'Accept' => 'application/json', 'form-password' => hash('sha256', 'local-secret'),
    ])->assertCreated();
});

it('requires the original public row revision and never silently rebases', function () {
    [, , $form, $row] = SubmissionFiles::fixture();
    $path = route('forms.upload-file', $form->slug);
    $body = [
        'field_id' => 'upload', 'expected_form_revision' => $form->definition_revision,
        'submission_hash' => $row->public_id, 'expected_submission_revision' => $row->submission_revision,
        'file' => UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ];
    $this->post($path, $body, ['Accept' => 'application/json'])->assertCreated()
        ->assertJsonPath('submission_revision', $row->submission_revision + 1);
    $this->post($path, $body, ['Accept' => 'application/json'])->assertStatus(412);
    expect(SubmissionFileObject::count())->toBe(1);
});

it('rechecks publication and original form CAS after the native HTTP ceremony', function () {
    [, , $form] = SubmissionFiles::fixture();
    $this->consumer->beforePrepare = function () use ($form): void {
        $form->update(['visibility' => 'draft']);
    };
    $this->post(route('forms.upload-file', $form->slug), [
        'field_id' => 'upload', 'expected_form_revision' => $form->definition_revision,
        'file' => UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ], ['Accept' => 'application/json'])->assertForbidden();
    expect(is_dir($this->fileRoot))->toBeFalse()->and(SubmissionFileObject::count())->toBe(0);
});

it('rejects an unbound named request instead of accepting route-name equality', function () {
    [, , $form] = SubmissionFiles::fixture();
    $route = new \Illuminate\Routing\Route('POST', '/api/forms/{form}/upload-file', fn () => null);
    $route->name('forms.upload-file')->bind(Request::create('/api/forms/x/upload-file', 'POST'));
    $route->setParameter('form', $form);
    $request = Request::create('/api/forms/x/upload-file', 'POST', ['expected_form_revision' => $form->definition_revision]);
    $request->setRouteResolver(fn () => $route);
    expect(fn () => PublicSubmissionFileAuthority::fromRequest($request))->toThrow(SubmissionFileException::class)
        ->and(is_dir($this->fileRoot))->toBeFalse();
});

it('inspects actual bounded bytes instead of trusting a client file size', function (string $contents, string $name) {
    [$actor, $workspace, $form] = SubmissionFiles::fixture();
    $file = UploadedFile::fake()->createWithContent($name, $contents)->size(0);
    expect(fn () => app(SubmissionFileStaging::class)->prepare(
        SubmissionFiles::target($actor, $form)->field('upload'),
        SubmissionFileSource::upload($file),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::InvalidSource->value)
        ->and(DB::table('submission_file_budgets')->where('workspace_id', $workspace->id)->value('pending_bytes'))->toBe(0)
        ->and(SubmissionFileObject::sole()->state)->toBe(SubmissionFileState::Erased)
        ->and(FormSubmissionFileDeletion::count())->toBe(0);
})->with([
    [str_repeat('x', 1025), 'large.txt'],
    ['<html><script>alert(1)</script></html>', 'active.html'],
    ['hello', "control\n.txt"],
]);

it('copies a Crypt-bound local temporary source without trusting a caller path or size', function () {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    Storage::fake();
    $uuid = (string) Str::uuid();
    $path = FileUploadPathService::getTmpFileUploadPath($uuid, $form, 'upload');
    Storage::put($path, 'hello');
    $token = app(TemporaryUploadService::class)->token($uuid, 'proof.txt', 5, $form, $form->properties[0], $row->id);
    $source = SubmissionFileSource::temporary($uuid, 'proof.txt', $token);
    $prepared = app(SubmissionFileStaging::class)->prepare(SubmissionFiles::target($actor, $form, $row)->field('upload'), $source);
    expect($prepared->bytes)->toBe(5)->and($prepared->digest)->toBe(hash('sha256', 'hello'))
        ->and(Storage::get($path))->toBe('hello')
        ->and(json_encode($source->__debugInfo(), JSON_THROW_ON_ERROR))->not->toContain($token);
});

it('rejects temporary token scope, size, expiry or content tampering and clears only its candidate', function (string $change) {
    [$actor, , $form, $row] = SubmissionFiles::fixture();
    Storage::fake();
    $uuid = (string) Str::uuid();
    $path = FileUploadPathService::getTmpFileUploadPath($uuid, $form, 'upload');
    Storage::put($path, 'hello');
    $token = app(TemporaryUploadService::class)->token(
        $uuid,
        'proof.txt',
        $change === 'size' ? 3 : 5,
        $form,
        ['id' => $change === 'field' ? 'another' : 'upload'],
        $change === 'row' ? null : $row->id,
    );
    if ($change === 'ciphertext') {
        $token = 'forged-token';
    } elseif ($change === 'expiry') {
        $this->travel(360)->seconds();
    }
    expect(fn () => app(SubmissionFileStaging::class)->prepare(
        SubmissionFiles::target($actor, $form, $row)->field('upload'),
        SubmissionFileSource::temporary($uuid, 'proof.txt', $token),
    ))->toThrow(SubmissionFileException::class, SubmissionFileFailure::InvalidSource->value)
        ->and(Storage::get($path))->toBe('hello')
        ->and(SubmissionFileObject::sole()->state)->toBe(SubmissionFileState::Erased);
    $this->travelBack();
})->with(['field', 'row', 'size', 'ciphertext', 'expiry']);

it('copies only the current same-origin server asset and sanitizes SVG bytes', function () {
    [$actor, , $form] = SubmissionFiles::fixture();
    Storage::fake();
    $name = Str::uuid().'.svg';
    Storage::put('assets/forms/'.$name, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>');
    $form->update(['logo_picture' => route('forms.assets.show', ['assetFileName' => $name])]);
    $form->refresh();
    $prepared = app(SubmissionFileStaging::class)->prepare(
        SubmissionFiles::target($actor, $form)->field('upload'),
        SubmissionFileSource::formLogo(),
    );
    $object = SubmissionFileObject::findOrFail($prepared->id);
    expect($prepared->mimeType)->toBe('image/svg+xml')
        ->and(file_get_contents($this->fileRoot.'/'.$object->path))->not->toContain('<script')
        ->and(Storage::get('assets/forms/'.$name))->toContain('<script');
});

it('uses the fresh completed count instead of a cached public form admission decision', function () {
    [, , $form] = SubmissionFiles::fixture();
    $form->update(['max_submissions_count' => 2]);
    $form->refresh();
    expect($form->submissions_count)->toBe(1);
    $this->consumer->beforePrepare = function () use ($form): void {
        $form->submissions()->create(['data' => [], 'status' => 'completed']);
    };
    $this->post(route('forms.upload-file', $form->slug), [
        'field_id' => 'upload', 'expected_form_revision' => $form->definition_revision,
        'file' => UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
    ], ['Accept' => 'application/json'])->assertForbidden();
    expect(is_dir($this->fileRoot))->toBeFalse()->and(SubmissionFileObject::count())->toBe(0);
});

it('reencodes real signature PNG bytes without treating them as human signing authority', function () {
    [$actor, , $form] = SubmissionFiles::fixture();
    $image = imagecreatetruecolor(2, 2);
    imagealphablending($image, false);
    imagesavealpha($image, true);
    imagefill($image, 0, 0, imagecolorallocatealpha($image, 0, 0, 0, 127));
    ob_start();
    imagepng($image);
    $png = ob_get_clean();
    imagedestroy($image);
    $source = SubmissionFileSource::signature('data:image/png;base64,'.base64_encode($png.'discarded-tail'));
    $store = new \App\Service\Forms\Submissions\Files\SubmissionFileLocalStore(
        \App\Service\Forms\Submissions\Files\SubmissionFileConfiguration::admission(),
    );
    $id = (string) Str::uuid();
    $inspection = \App\Service\Forms\Submissions\Files\SubmissionFileStripes::run($store, [$id], fn ($stripes) => $stripes->outsideRoots(
        fn () => app(\App\Service\Forms\Submissions\Files\SubmissionFileSourceReader::class)->read(
            $stripes,
            $id,
            $source,
            SubmissionFiles::target($actor, $form)->field('signature'),
            $form,
            ['id' => 'signature', 'type' => 'signature'],
            1024,
        ),
    ));
    expect($inspection['mime_type'])->toBe('image/png')
        ->and($inspection['contents'])->not->toContain('discarded-tail')
        ->and(getimagesizefromstring($inspection['contents'])[0])->toBe(2)
        ->and(SubmissionFileObject::count())->toBe(0)
        ->and(fn () => json_encode($source, JSON_THROW_ON_ERROR))->toThrow(LogicException::class);
    $decoded = imagecreatefromstring($inspection['contents']);
    expect(imagecolorsforindex($decoded, imagecolorat($decoded, 0, 0))['alpha'])->toBe(127);
    imagedestroy($decoded);
});
