<?php

use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\McpArtifactConfiguration;
use App\Service\Mcp\Exports\ExportComponents;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\RenderedExport;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    $this->artifactStorageRoot = storage_path('framework/testing/mcp-artifact-'.Str::uuid());
});

afterEach(function () {
    Storage::forgetDisk('mcp-private');
    if (is_dir($this->artifactStorageRoot)) {
        expect(is_link($this->artifactStorageRoot))->toBeFalse();
        (new Filesystem())->deleteDirectory($this->artifactStorageRoot);
    }
});

it('leaves artifact storage unresolved and public retrieval absent by default', function () {
    expect(app(McpArtifactConfiguration::class)->diskName())->toBeNull()
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse()
        ->and(app()->bound(ExportComponents::class))->toBeFalse()
        ->and(Illuminate\Support\Facades\Route::has('mcp.artifacts.content'))->toBeFalse();
    expect(fn () => app(EncryptedArtifactStore::class))->toThrow(LogicException::class);
});

it('writes only encrypted private bytes to an explicit physical local disk', function () {
    config([
        'mcp.formy.artifacts.disk' => 'mcp-private',
        'filesystems.disks.mcp-private.root' => $this->artifactStorageRoot,
    ]);
    $store = app(EncryptedArtifactStore::class);
    expect($store->qualified())->toBeTrue()
        ->and(app(EncryptedArtifactStore::class))->toBe($store)
        ->and($store->limits())->toBe(app(ExportLimits::class))
        ->and(app()->bound(ExportComponents::class))->toBeFalse();
    $id = (string) Str::uuid();
    $content = "PRIVATE_ARTIFACT_CONFIGURATION_CANARY\n";
    $document = new RenderedExport(ExportFormat::Csv, $content, $store->limits());
    $store->put($id, $document);
    expect($store->read($id, $document->bytes, $document->digest))->toBe($content);
    $disk = Storage::disk('mcp-private');
    $files = $disk->allFiles();
    expect($files)->toHaveCount(1)
        ->and($disk->get($files[0]))->not->toContain($content)
        ->and($disk->getVisibility($files[0]))->toBe('private')
        ->and(fileperms($disk->path($files[0])) & 0777)->toBe(0600)
        ->and(fileperms($this->artifactStorageRoot) & 0777)->toBe(0700)
        ->and($disk->getConfig()['serve'])->toBeFalse()
        ->and($disk->getConfig())->not->toHaveKey('url');
    $store->delete($id);
    expect($disk->allFiles())->toBe([]);
});

it('rejects cached filesystem drift instead of accepting a different root', function () {
    config([
        'mcp.formy.artifacts.disk' => 'mcp-private',
        'filesystems.disks.mcp-private.root' => $this->artifactStorageRoot,
    ]);
    Storage::disk('mcp-private');
    config(['filesystems.disks.mcp-private.root' => $this->artifactStorageRoot.'/changed']);

    expect(fn () => app(EncryptedArtifactStore::class))->toThrow(LogicException::class);
});

it('rejects an existing public root instead of silently changing its permissions', function () {
    (new Filesystem())->makeDirectory($this->artifactStorageRoot, 0755, recursive: true);
    chmod($this->artifactStorageRoot, 0755);
    config([
        'mcp.formy.artifacts.disk' => 'mcp-private',
        'filesystems.disks.mcp-private.root' => $this->artifactStorageRoot,
    ]);
    expect(fn () => app(EncryptedArtifactStore::class))->toThrow(LogicException::class)
        ->and(fileperms($this->artifactStorageRoot) & 0777)->toBe(0755)
        ->and(Storage::disk('mcp-private')->allFiles())->toBe([]);
});

it('rejects a symlinked physical root even when its target is private', function () {
    (new Filesystem())->makeDirectory($this->artifactStorageRoot.'/physical', 0700, recursive: true);
    expect(symlink($this->artifactStorageRoot.'/physical', $this->artifactStorageRoot.'/linked'))->toBeTrue();
    config([
        'mcp.formy.artifacts.disk' => 'mcp-private',
        'filesystems.disks.mcp-private.root' => $this->artifactStorageRoot.'/linked',
    ]);
    expect(fn () => app(EncryptedArtifactStore::class))->toThrow(LogicException::class)
        ->and(Storage::disk('mcp-private')->allFiles())->toBe([]);
});
