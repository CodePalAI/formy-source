<?php

use App\Models\User;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiAttachmentStore;
use App\Service\Storage\FileUploadPathService;
use App\Service\AI\AiAttachmentTypes;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

uses(Tests\TestCase::class, Illuminate\Foundation\Testing\RefreshDatabase::class);

/**
 * The tier cap counts unique ids; resolution must not count more than that.
 *
 * Naming one staged file ten times passed the plan assertion - which
 * de-duplicates - and then resolved to ten attachments, because resolution did
 * not. The same scan would be base64-encoded into the request ten times: ten
 * vision payloads billed, one slot of the cap spent, and a 15MB file becoming
 * 200MB of string inside a worker with no reason to expect it.
 */
it('resolves a repeated id once, however many times it is named', function () {
    Storage::fake();
    $user = User::factory()->create();
    $store = app(AiAttachmentStore::class);
    $attachment = $store->store(UploadedFile::fake()->create('page.pdf', 8, 'application/pdf'), $user);

    $resolved = $store->resolve(array_fill(0, 10, $attachment->id), $user);

    expect($resolved)->toHaveCount(1)
        ->and($resolved[0]->id)->toBe($attachment->id);
});

it('still resolves genuinely different files', function () {
    Storage::fake();
    $user = User::factory()->create();
    $store = app(AiAttachmentStore::class);
    $first = $store->store(UploadedFile::fake()->create('one.pdf', 8, 'application/pdf'), $user);
    $second = $store->store(UploadedFile::fake()->create('two.pdf', 8, 'application/pdf'), $user);

    expect($store->resolve([$first->id, $second->id, $first->id], $user))->toHaveCount(2);
});

/**
 * A Hebrew filename shared from a phone can arrive wrapped in invisible bidi
 * marks: U+200E, then U+2068 ... U+2069 around the stem (the name in
 * FORMY-PHP-4P, uploaded from an iPhone). Flysystem refuses any `\p{C}`
 * character in a path, so stripping only ASCII controls let that name through
 * to `storeAs()`, which threw `CorruptedPathDetected` and failed the upload
 * with a 500.
 */
it('stores a file whose name carries the bidi marks a phone wraps Hebrew names in', function () {
    Storage::fake();
    $user = User::factory()->create();
    $store = app(AiAttachmentStore::class);
    $original = "\u{200E}\u{2068}הסכם-למתן-שירותים-כלה\u{2069}.pdf";

    $attachment = $store->store(UploadedFile::fake()->create($original, 8, 'application/pdf'), $user);

    expect($attachment->name)->toBe('הסכם-למתן-שירותים-כלה.pdf')
        ->and(Storage::exists($attachment->path))->toBeTrue()
        ->and($store->find($attachment->id, $user)?->name)->toBe('הסכם-למתן-שירותים-כלה.pdf');
});

it('keeps every invisible format or control character out of a staged name', function (string $original, string $expected) {
    expect(AiAttachmentStore::safeName($original))->toBe($expected);
})->with([
    'bidi isolate and mark' => ["\u{200E}\u{2068}חוזה שכירות\u{2069}.pdf", 'חוזה שכירות.pdf'],
    'right-to-left override' => ["invoice\u{202E}fdp.exe", 'invoicefdp.exe'],
    'zero-width and byte-order marks' => ["\u{FEFF}scan\u{200B}.png", 'scan.png'],
    'a mark that hid a leading dot' => ["\u{200F}.env.pdf", 'env.pdf'],
    'C1 control' => ["report\u{0085}.pdf", 'report.pdf'],
    'nothing but marks' => ["\u{200E}\u{2068}\u{2069}", 'document'],
]);

it('never resolves another account\'s staged file', function () {
    Storage::fake();
    $owner = User::factory()->create();
    $stranger = User::factory()->create();
    $attachment = app(AiAttachmentStore::class)
        ->store(UploadedFile::fake()->create('private.pdf', 8, 'application/pdf'), $owner);

    expect(app(AiAttachmentStore::class)->resolve([$attachment->id], $stranger))->toBe([]);
});

/**
 * The combined ceiling has to hold server-side.
 *
 * 15MB per file and ten files permit 150MB in one completion - three times
 * what the provider accepts. The browser refuses it, which is exactly why the
 * browser cannot be the only thing that refuses it.
 */
it('keeps a combined ceiling well inside what the provider will take', function () {
    expect(AiAttachmentTypes::MAX_TOTAL_KILOBYTES)
        ->toBeLessThan(AiAttachmentTypes::MAX_KILOBYTES_PER_FILE * AiAttachmentTypes::MAX_FILES_CEILING);
});

it('retains staged attachments on the completion and removes the staging directory', function () {
    config(['filesystems.default' => 'local', 'services.openai.attachment_retention_days' => 30]);
    Storage::fake('local');
    $user = User::factory()->create();
    $store = app(AiAttachmentStore::class);
    $attachment = $store->store(UploadedFile::fake()->create('contract.pdf', 8, 'application/pdf'), $user);
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'build a form',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['attachments' => [$attachment->toArray()]],
        'ip' => '127.0.0.1',
    ]);

    $retained = $store->retain([$attachment], $completion);
    $completion->refresh();

    $retainedPath = FileUploadPathService::getRetainedAiAttachmentPath($completion->id, $attachment->id, 'contract.pdf');
    expect($retained[0]->path)->toBe($retainedPath)
        ->and(Storage::exists($retainedPath))->toBeTrue()
        ->and(Storage::exists(dirname($attachment->path)))->toBeFalse()
        ->and($completion->context['attachments'][0]['path'])->toBe($retainedPath)
        ->and($completion->attachments_expire_at)->not->toBeNull();
});

it('leaves staged attachments alone when retention is disabled', function () {
    config(['filesystems.default' => 'local', 'services.openai.attachment_retention_days' => 0]);
    Storage::fake('local');
    $user = User::factory()->create();
    $store = app(AiAttachmentStore::class);
    $attachment = $store->store(UploadedFile::fake()->create('contract.pdf', 8, 'application/pdf'), $user);
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'build a form',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['attachments' => [$attachment->toArray()]],
        'ip' => '127.0.0.1',
    ]);

    $retained = $store->retain([$attachment], $completion);

    expect($retained[0]->path)->toBe($attachment->path)
        ->and(Storage::exists($attachment->path))->toBeTrue()
        ->and($completion->fresh()->attachments_expire_at)->toBeNull();
});

it('retains document reads under a stable document attachment id', function () {
    config(['filesystems.default' => 'local', 'services.openai.attachment_retention_days' => 30]);
    Storage::fake('local');
    $user = User::factory()->create();
    Storage::put('tmp/scan.pdf', 'scan bytes');
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'form_prompt' => 'scan.pdf',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => [
            'file_path' => 'tmp/scan.pdf',
            'file_name' => 'scan.pdf',
            'mime_type' => 'application/pdf',
            'file_size' => 10,
        ],
        'ip' => '127.0.0.1',
    ]);

    $path = app(AiAttachmentStore::class)->retainDocument($completion);

    expect($path)->toBe(FileUploadPathService::getRetainedAiAttachmentPath($completion->id, 'document', 'scan.pdf'))
        ->and(Storage::get($path))->toBe('scan bytes')
        ->and(Storage::exists('tmp/scan.pdf'))->toBeFalse()
        ->and($completion->fresh()->context['file_path'])->toBe($path);
});
