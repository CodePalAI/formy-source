<?php

use App\Console\Commands\CleanAiAttachments;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Service\AI\AiAttachmentStore;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config(['filesystems.default' => 'local']);
    Storage::fake('local');
});

function stageFor(User $user, string $name = 'contract.pdf'): string
{
    return app(AiAttachmentStore::class)
        ->store(UploadedFile::fake()->create($name, 8, 'application/pdf'), $user)
        ->id;
}

function ageAttachment(User $user, string $id, int $hours): void
{
    $directory = 'tmp/ai/' . $user->id . '/' . $id;
    foreach (Storage::files($directory) as $file) {
        touch(Storage::path($file), now()->subHours($hours)->getTimestamp());
    }
}

it('keeps an attachment somebody may still be writing a prompt for', function () {
    $user = User::factory()->create();
    $id = stageFor($user);
    ageAttachment($user, $id, CleanAiAttachments::RETENTION_HOURS - 1);

    $this->artisan('forms:ai-attachments-cleanup')->assertSuccessful();

    expect(app(AiAttachmentStore::class)->find($id, $user))->not->toBeNull();
});

it('removes an attachment no generation ever came back for', function () {
    $user = User::factory()->create();
    $id = stageFor($user);
    ageAttachment($user, $id, CleanAiAttachments::RETENTION_HOURS + 1);

    $this->artisan('forms:ai-attachments-cleanup')->assertSuccessful();

    expect(app(AiAttachmentStore::class)->find($id, $user))->toBeNull()
        ->and(Storage::exists('tmp/ai/' . $user->id . '/' . $id))->toBeFalse();
});

it('takes the stale and leaves the fresh in the same account', function () {
    $user = User::factory()->create();
    $stale = stageFor($user, 'old.pdf');
    $fresh = stageFor($user, 'new.pdf');
    ageAttachment($user, $stale, CleanAiAttachments::RETENTION_HOURS + 2);

    expect(app(AiAttachmentStore::class)->prune(now()->subHours(CleanAiAttachments::RETENTION_HOURS)->getTimestamp()))
        ->toBe(1)
        ->and(app(AiAttachmentStore::class)->find($stale, $user))->toBeNull()
        ->and(app(AiAttachmentStore::class)->find($fresh, $user))->not->toBeNull();
});

/**
 * A directory with no file in it is a half-finished write or a partial delete.
 * Left alone it would be walked on every run forever.
 */
it('clears out an empty attachment directory', function () {
    $user = User::factory()->create();
    Storage::makeDirectory('tmp/ai/' . $user->id . '/2f1c8d40-0000-4000-8000-000000000000');

    $this->artisan('forms:ai-attachments-cleanup')->assertSuccessful();

    expect(Storage::exists('tmp/ai/' . $user->id))->toBeFalse();
});

it('never reaches outside its own staging root', function () {
    $user = User::factory()->create();
    Storage::put('tmp/other/keep.txt', 'keep');
    Storage::put('forms/keep.txt', 'keep');
    $id = stageFor($user);
    ageAttachment($user, $id, CleanAiAttachments::RETENTION_HOURS + 1);

    $this->artisan('forms:ai-attachments-cleanup')->assertSuccessful();

    expect(Storage::exists('tmp/other/keep.txt'))->toBeTrue()
        ->and(Storage::exists('forms/keep.txt'))->toBeTrue();
});

it('purges expired retained attachments while keeping unexpired ones and pruning stale staging', function () {
    $expired = AiFormCompletion::create([
        'form_prompt' => 'expired',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'context' => [
            'attachments' => [[
                'id' => '2f1c8d40-0000-4000-8000-000000000000',
                'name' => 'old.pdf',
                'mime_type' => 'application/pdf',
                'size' => 8,
                'path' => FileUploadPathService::getRetainedAiAttachmentPath(1, '2f1c8d40-0000-4000-8000-000000000000', 'old.pdf'),
            ]],
        ],
        'attachments_expire_at' => now()->subMinute(),
        'ip' => '127.0.0.1',
    ]);
    Storage::put($expired->context['attachments'][0]['path'], 'old');

    $fresh = AiFormCompletion::create([
        'form_prompt' => 'fresh',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'context' => [
            'attachments' => [[
                'id' => '2f1c8d40-0000-4000-8000-000000000001',
                'name' => 'new.pdf',
                'mime_type' => 'application/pdf',
                'size' => 8,
                'path' => FileUploadPathService::getRetainedAiAttachmentPath(2, '2f1c8d40-0000-4000-8000-000000000001', 'new.pdf'),
            ]],
        ],
        'attachments_expire_at' => now()->addDay(),
        'ip' => '127.0.0.1',
    ]);
    Storage::put($fresh->context['attachments'][0]['path'], 'new');

    $user = User::factory()->create();
    $staged = stageFor($user);
    ageAttachment($user, $staged, CleanAiAttachments::RETENTION_HOURS + 1);

    $this->artisan('forms:ai-attachments-cleanup')
        ->assertSuccessful()
        ->expectsOutput('Deleted 1 unclaimed AI attachment(s).')
        ->expectsOutput('Deleted 1 retained AI attachment completion(s).');

    expect(Storage::exists($expired->context['attachments'][0]['path']))->toBeFalse()
        ->and($expired->fresh()->attachments_expire_at)->toBeNull()
        ->and($expired->fresh()->context['attachments_purged_at'])->not->toBeNull()
        ->and(Storage::exists($fresh->context['attachments'][0]['path']))->toBeTrue()
        ->and($fresh->fresh()->attachments_expire_at)->not->toBeNull()
        ->and(app(AiAttachmentStore::class)->find($staged, $user))->toBeNull();
});

it('keeps an expired completion eligible for cleanup when storage refuses deletion', function () {
    $completion = AiFormCompletion::create([
        'form_prompt' => 'cleanup retry',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'context' => ['file_path' => 'ai-attachments/123/document/source.pdf'],
        'attachments_expire_at' => now()->subMinute(),
        'ip' => '127.0.0.1',
    ]);
    $disk = Storage::disk();
    $path = $completion->context['file_path'];
    $disk->put($path, 'source');
    $attempts = 0;

    $store = Mockery::mock(AiAttachmentStore::class);
    $store->shouldReceive('prune')->twice()->andReturn(0);
    $this->instance(AiAttachmentStore::class, $store);
    Storage::shouldReceive('deleteDirectory')->with(dirname($path))->twice()
        ->andReturnUsing(function (string $directory) use ($disk, &$attempts): bool {
            return ++$attempts > 1 && $disk->deleteDirectory($directory);
        });

    $this->artisan('forms:ai-attachments-cleanup')
        ->expectsOutput('AI attachment cleanup failed; files were retained.')
        ->assertFailed();

    expect($completion->fresh()->attachments_expire_at)->not->toBeNull()
        ->and($completion->fresh()->context)->not->toHaveKey('attachments_purged_at')
        ->and($disk->exists($path))->toBeTrue();

    $this->artisan('forms:ai-attachments-cleanup')->assertSuccessful();

    expect($completion->fresh()->attachments_expire_at)->toBeNull()
        ->and($completion->fresh()->context['attachments_purged_at'])->not->toBeNull()
        ->and($disk->exists($path))->toBeFalse();
});

it('cleans a retained attachment at its exact expiry', function () {
    $this->freezeSecond();
    $completion = AiFormCompletion::create([
        'form_prompt' => 'expired now',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'context' => ['file_path' => 'ai-attachments/123/document/source.pdf'],
        'attachments_expire_at' => now(),
        'ip' => '127.0.0.1',
    ]);
    Storage::put($completion->context['file_path'], 'source');

    $this->artisan('forms:ai-attachments-cleanup')->assertSuccessful();

    expect(Storage::exists($completion->context['file_path']))->toBeFalse()
        ->and($completion->fresh()->attachments_expire_at)->toBeNull();
});

it('reports a failed staging deletion instead of counting it as removed', function () {
    $directory = 'tmp/ai/123/2f1c8d40-0000-4000-8000-000000000000';
    $disk = Mockery::mock(\Illuminate\Filesystem\FilesystemAdapter::class);
    $disk->shouldReceive('directories')->with('tmp/ai')->andReturn(['tmp/ai/123']);
    $disk->shouldReceive('directories')->with('tmp/ai/123')->andReturn([$directory]);
    $disk->shouldReceive('files')->with($directory)->andReturn([$directory . '/source.pdf']);
    $disk->shouldReceive('lastModified')->andReturn(now()->subDays(2)->getTimestamp());
    $disk->shouldReceive('deleteDirectory')->with($directory)->once()->andReturnFalse();
    Storage::shouldReceive('disk')->with('local')->andReturn($disk);

    $this->artisan('forms:ai-attachments-cleanup')
        ->expectsOutput('AI attachment cleanup failed; files were retained.')
        ->assertFailed();
});
