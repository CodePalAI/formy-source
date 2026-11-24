<?php

use App\Http\Controllers\Forms\FormController;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * The form-asset endpoint only accepts images and audio (it is unauthenticated,
 * so anything else would make it a public file drop). These throttle tests care
 * about rate-limit buckets, not file types, so they post a real 1x1 PNG —
 * acceptance is decided by content sniffing, not by the extension.
 */
function fakeAssetPng(): string
{
    return base64_decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    );
}

/**
 * A minimal but genuinely sniffable MP3: an ID3v2 tag followed by MPEG-1
 * Layer III frame headers. `finfo` reports this as `audio/mpeg`.
 */
function fakeAssetMp3(): string
{
    return "ID3\x03\x00\x00\x00\x00\x00\x00" . str_repeat("\xff\xfb\x90\x00" . str_repeat("\x00", 400), 4);
}

/**
 * A WebM/Matroska EBML header. This is the case that made the naive
 * `str_starts_with($mime, 'audio/')` gate wrong: an audio-only .webm sniffs as
 * `video/webm`, even though the nf-audio block advertises .webm as supported.
 */
function fakeAssetWebm(): string
{
    return "\x1aE\xdf\xa3\x01\x00\x00\x00\x00\x00\x00\x1f\x42\x82\x84webm" . str_repeat("\x00", 200);
}

it('rejects html uploads in the temp upload endpoint', function () {
    Storage::fake();

    $response = $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('evil.html', '<html><script>alert(1)</script></html>'),
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors('file');
});

it('rejects xml uploads in the temp upload endpoint', function () {
    Storage::fake();

    $response = $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('evil.xml', '<?xml version="1.0"?><root><script/></root>'),
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors('file');
});

it('sanitizes svg uploads before storing them in temporary storage', function () {
    Storage::fake();

    $response = $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('evil.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="5" height="5"/></svg>'),
    ]);

    $response->assertCreated();

    $storedContents = Storage::get($response->json('key'));
    expect($storedContents)
        ->not->toContain('<script')
        ->toContain('<svg');
});

it('rejects blocked active content when moving temp files to public assets', function () {
    Storage::fake();

    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, '<html><script>alert(1)</script></html>');

    $response = $this->postJson('/open/forms/assets/upload', [
        'url' => 'evil_' . $uuid . '.html',
        'type' => 'files',
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors('url');
});

it('sanitizes svg files when moving them to public assets', function () {
    Storage::fake();

    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="5" height="5"/></svg>');

    $response = $this->postJson('/open/forms/assets/upload', [
        'url' => 'evil_' . $uuid . '.svg',
        'type' => 'files',
    ]);

    $response->assertOk();

    $storedContents = Storage::get(FormController::ASSETS_UPLOAD_PATH . '/evil_' . $uuid . '.svg');
    expect($storedContents)
        ->not->toContain('<script')
        ->toContain('<svg');
});

it('throttles unauthenticated upload endpoints without counting a request twice', function () {
    Storage::fake();
    config([
        'opnform.public_uploads.rate_limit.per_minute' => 10,
        'opnform.public_uploads.rate_limit.per_hour' => 30,
    ]);
    $this->withMiddleware(ThrottleRequests::class);
    $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.10']);

    for ($attempt = 0; $attempt < 10; $attempt++) {
        $response = $this->post('/upload-file', [
            'file' => UploadedFile::fake()->createWithContent('note-' . $attempt . '.txt', 'ok'),
        ]);

        $response->assertCreated();
    }

    $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('note-throttled.txt', 'ok'),
    ])->assertStatus(429);

    $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.11']);

    for ($attempt = 0; $attempt < 10; $attempt++) {
        $uuid = (string) Str::uuid();
        Storage::put('tmp/' . $uuid, fakeAssetPng());

        $response = $this->postJson('/open/forms/assets/upload', [
            'url' => 'asset_' . $uuid . '.png',
            'type' => 'files',
        ]);

        $response->assertOk();
    }

    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, fakeAssetPng());

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'asset_' . $uuid . '.png',
        'type' => 'files',
    ])->assertStatus(429);
});

it('keeps public upload endpoint rate limit buckets separate for the same client', function () {
    Storage::fake();
    config([
        'opnform.public_uploads.rate_limit.per_minute' => 10,
        'opnform.public_uploads.rate_limit.per_hour' => 30,
    ]);
    $this->withMiddleware(ThrottleRequests::class);
    $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.12']);

    for ($attempt = 0; $attempt < 10; $attempt++) {
        $this->post('/upload-file', [
            'file' => UploadedFile::fake()->createWithContent('note-' . $attempt . '.txt', 'ok'),
        ])->assertCreated();
    }

    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, fakeAssetPng());

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'asset_' . $uuid . '.png',
        'type' => 'files',
    ])->assertOk();
});

it('refuses to move a non-image into public form assets', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, 'just a text file, not an image');

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'asset_' . $uuid . '.txt',
        'type' => 'files',
    ])->assertUnprocessable()->assertJsonValidationErrors('url');

    expect(Storage::exists(FormController::ASSETS_UPLOAD_PATH . '/asset_' . $uuid . '.txt'))->toBeFalse();
});

it('ignores a spoofed image extension and inspects the actual bytes', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, 'MZ this is really a binary, not a png');

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'asset_' . $uuid . '.png',
        'type' => 'files',
    ])->assertUnprocessable()->assertJsonValidationErrors('url');
});

it('accepts an audio asset so the nf-audio upload tab actually works', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, fakeAssetMp3());

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'lesson_' . $uuid . '.mp3',
        'type' => 'files',
    ])->assertOk();

    expect(Storage::exists(FormController::ASSETS_UPLOAD_PATH . '/lesson_' . $uuid . '.mp3'))->toBeTrue();
});

it('accepts a webm audio asset even though it sniffs as video/webm', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, fakeAssetWebm());

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'lesson_' . $uuid . '.webm',
        'type' => 'files',
    ])->assertOk();

    expect(Storage::exists(FormController::ASSETS_UPLOAD_PATH . '/lesson_' . $uuid . '.webm'))->toBeTrue();
});

it('still refuses a non-media asset now that audio is allowed', function () {
    Storage::fake();
    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, '%PDF-1.4 not media at all');

    $this->postJson('/open/forms/assets/upload', [
        'url' => 'doc_' . $uuid . '.mp3',
        'type' => 'files',
    ])->assertUnprocessable()->assertJsonValidationErrors('url');

    expect(Storage::exists(FormController::ASSETS_UPLOAD_PATH . '/doc_' . $uuid . '.mp3'))->toBeFalse();
});
