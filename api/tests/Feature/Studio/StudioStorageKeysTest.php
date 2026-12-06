<?php

use App\Models\Studio\StudioDocumentVersion;
use App\Service\Studio\Engine\EngineFile;
use App\Service\Studio\StudioStorage;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Tests\Helpers\StudioFakes;

/*
 * The storage under every studio read, link and engine request. Its disk
 * holds every customer's uploads, so whatever hands it a key (a template's
 * settings, a stored row, a manifest), it reads, links and sends only the
 * studio's own files: studio/{workspace}/… and studio/assets/….
 */

beforeEach(function () {
    Storage::fake();
    // What each refused key would reach, were the disk asked for it.
    foreach (['forms/42/submissions/1337/render.pdf', 'forms/x', 'etc/passwd', 'studio/x', 'studio/abc/x', 'studio/5/x'] as $foreign) {
        Storage::put($foreign, 'not a studio file');
    }
    Storage::put('studio/5/documents/x.pdf', '%PDF-1.7 the workspace\'s own');
    Storage::put('studio/assets/x.png', StudioFakes::png());
    $this->storage = app(StudioStorage::class);
});

dataset('keys that are not the studio\'s', [
    'another customer\'s upload' => ['forms/42/submissions/1337/render.pdf', 'forms'],
    'the same, by backslashes' => ['forms\\42\\submissions\\1337\\render.pdf', 'forms'],
    'a way out of studio/' => ['studio/../forms/x', 'studio'],
    'a way out, by backslashes' => ['studio/5/..\\..\\forms\\x', 'studio'],
    'a leading slash' => ['/etc/passwd', ''],
    'an empty segment' => ['studio//x', 'studio'],
    'a workspace that is not a number' => ['studio/abc/x', 'studio'],
    'a dot segment' => ['studio/5/./x', 'studio'],
    'a folder, no file' => ['studio/5/', 'studio'],
]);

dataset('the studio\'s own keys', [
    'a workspace\'s file' => 'studio/5/documents/x.pdf',
    'a shared asset' => 'studio/assets/x.png',
]);

it('reads no file that is not the studio\'s', function (string $key) {
    expect(fn () => $this->storage->get($key))->toThrow(InvalidArgumentException::class);
})->with('keys that are not the studio\'s');

it('neither finds nor writes a file that is not the studio\'s', function (string $key) {
    expect($this->storage->exists($key))->toBeFalse()
        ->and(fn () => $this->storage->put($key, 'over another upload'))->toThrow(InvalidArgumentException::class);
    // Nothing written over another customer's upload.
    expect(Storage::get('forms/42/submissions/1337/render.pdf'))->toBe('not a studio file');
})->with('keys that are not the studio\'s');

it('links no file that is not the studio\'s', function (string $key) {
    expect(fn () => $this->storage->temporaryUrl($key))->toThrow(InvalidArgumentException::class)
        ->and(fn () => $this->storage->temporaryUrl($key, 'x.pdf', 5))->toThrow(InvalidArgumentException::class);
})->with('keys that are not the studio\'s');

it('serves no file that is not the studio\'s, even by a link signed for it', function (string $key) {
    $this->get(URL::temporaryPublicSignedRoute('studio.files.show', now()->addMinutes(5), ['path' => StudioStorage::encodePath($key)]))
        ->assertNotFound();
})->with('keys that are not the studio\'s');

it('shows no picture of a file that is not the studio\'s, and logs only the first segment of its key', function (string $key, string $first) {
    Log::spy();

    expect($this->storage->urlOrNull($key, 60))->toBeNull();

    Log::shouldHaveReceived('warning')->once()->with(Mockery::type('string'), ['first_segment' => $first]);
})->with('keys that are not the studio\'s');

it('sends the engine no file that is not the studio\'s', function (string $key) {
    $version = (new StudioDocumentVersion())->forceFill(['storage_path' => $key]);

    expect(fn () => EngineFile::fromPath($key, 'template.docx'))->toThrow(InvalidArgumentException::class)
        // A version's file is refused where it is read or linked, by URL or inline.
        ->and(fn () => EngineFile::fromVersion($version)->payload('url'))->toThrow(InvalidArgumentException::class)
        ->and(fn () => EngineFile::fromVersion($version)->payload('inline'))->toThrow(InvalidArgumentException::class);
})->with('keys that are not the studio\'s');

it('reads, links, shows and sends the studio\'s own files', function (string $key) {
    $bytes = Storage::get($key);
    $link = $this->storage->temporaryUrl($key, null, 5)['url'];

    expect($this->storage->exists($key))->toBeTrue()
        ->and($this->storage->get($key))->toBe($bytes)
        ->and($this->get($link)->assertOk()->streamedContent())->toBe($bytes)
        ->and($this->get($this->storage->urlOrNull($key, 5))->assertOk()->streamedContent())->toBe($bytes)
        ->and(EngineFile::fromPath($key)->contents())->toBe($bytes)
        ->and(EngineFile::fromPath($key)->payload('url'))->toHaveKeys(['input_url', 'filename']);
})->with('the studio\'s own keys');
