<?php

use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ArtifactWriteUncertain;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\RenderedExport;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Schemas\ContractViolation;
use Illuminate\Contracts\Encryption\Encrypter as EncryptionContract;
use Illuminate\Contracts\Filesystem\Filesystem as FilesystemContract;
use Illuminate\Encryption\Encrypter;
use Illuminate\Filesystem\Filesystem as LocalFiles;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Support\Str;
use League\Flysystem\Filesystem;
use League\Flysystem\Local\LocalFilesystemAdapter;

beforeEach(function () {
    $this->artifactRoot = sys_get_temp_dir().'/formy-mcp-artifact-'.bin2hex(random_bytes(12));
    mkdir($this->artifactRoot, 0700);
    file_put_contents($this->artifactRoot.'/.test-owner', hash('sha256', __FILE__));
    $adapter = new LocalFilesystemAdapter($this->artifactRoot.'/objects');
    $this->artifactDisk = new FilesystemAdapter(new Filesystem($adapter), $adapter);
    $this->artifactCipher = new Encrypter(random_bytes(32), 'AES-256-GCM');
    $this->artifactStore = new EncryptedArtifactStore($this->artifactDisk, $this->artifactCipher);
    $this->artifactId = (string) Str::uuid();
});

afterEach(function () {
    expect(str_starts_with($this->artifactRoot, sys_get_temp_dir().'/formy-mcp-artifact-'))->toBeTrue();
    expect(file_get_contents($this->artifactRoot.'/.test-owner'))->toBe(hash('sha256', __FILE__));
    (new LocalFiles())->deleteDirectory($this->artifactRoot);
});

it('writes genuine private encrypted bytes and verifies exact content without storage URLs', function () {
    $document = new RenderedExport(ExportFormat::Json, '{"value":"PRIVATE_ARTIFACT_CANARY","amount":"999999999999999999.999999"}');
    $this->artifactStore->put($this->artifactId, $document);
    $files = $this->artifactDisk->allFiles();
    expect($files)->toHaveCount(1)
        ->and($files[0])->toBe('exports/v1/'.substr($this->artifactId, 0, 2).'/'.$this->artifactId.'.enc')
        ->and($this->artifactDisk->getVisibility($files[0]))->toBe('private')
        ->and($this->artifactDisk->get($files[0]))->not->toContain('PRIVATE_ARTIFACT_CANARY', '999999999999999999')
        ->and($this->artifactStore->read($this->artifactId, $document->bytes, $document->digest))->toBe($document->content);
    $this->artifactStore->delete($this->artifactId);
    $this->artifactStore->delete($this->artifactId);
    expect($this->artifactDisk->allFiles())->toBe([]);
});

it('reconciles an identical existing object without overwriting and rejects a different document', function () {
    $document = new RenderedExport(ExportFormat::Json, '{"value":"approved"}');
    $this->artifactStore->put($this->artifactId, $document);
    $key = $this->artifactDisk->allFiles()[0];
    $original = $this->artifactDisk->get($key);
    $this->artifactStore->put($this->artifactId, $document);
    expect($this->artifactDisk->get($key))->toBe($original);
    expect(fn () => $this->artifactStore->put($this->artifactId, new RenderedExport(ExportFormat::Json, '{"value":"different"}')))
        ->toThrow(OperationException::class);
    expect($this->artifactDisk->get($key))->toBe($original);
});

it('rejects authenticated ciphertext substitution and corruption without returning partial bytes', function () {
    $document = new RenderedExport(ExportFormat::Json, '{"value":"approved"}');
    $this->artifactStore->put($this->artifactId, $document);
    $key = $this->artifactDisk->allFiles()[0];
    foreach ([$this->artifactCipher->encrypt('other private bytes', false), 'damaged ciphertext'] as $ciphertext) {
        $this->artifactDisk->put($key, $ciphertext, ['visibility' => 'private']);
        expect(fn () => $this->artifactStore->read($this->artifactId, $document->bytes, $document->digest))
            ->toThrow(OperationException::class);
    }
});

it('bounds ciphertext reads before attempting decryption', function () {
    $limits = new ExportLimits(fileBytes: 16);
    $cipher = Mockery::mock(EncryptionContract::class);
    $cipher->shouldNotReceive('decrypt');
    $store = new EncryptedArtifactStore($this->artifactDisk, $cipher, $limits);
    $key = 'exports/v1/'.substr($this->artifactId, 0, 2).'/'.$this->artifactId.'.enc';
    $this->artifactDisk->put($key, str_repeat('x', $limits->ciphertextBytes() + 1024));
    expect(fn () => $store->read($this->artifactId, 16, hash('sha256', str_repeat('x', 16))))
        ->toThrow(OperationException::class);
});

it('never accepts a path or destination in place of a server artifact UUID', function (string $id) {
    $document = new RenderedExport(ExportFormat::Json, '{}');
    expect(fn () => $this->artifactStore->put($id, $document))->toThrow(ContractViolation::class);
    expect(fn () => $this->artifactStore->delete($id))->toThrow(ContractViolation::class);
    expect($this->artifactDisk->allFiles())->toBe([]);
})->with(['../outside', '/private/file', 'https://example.invalid/object', 'exports/v1/file.enc']);

it('enforces fixed export and storage ceilings', function () {
    foreach ([
        ['rows' => 0], ['rows' => 501], ['snapshotBytes' => 65537],
        ['fileBytes' => 262145], ['activePerConnection' => 11], ['retentionSeconds' => 3601],
    ] as $arguments) {
        expect(fn () => new ExportLimits(...$arguments))->toThrow(InvalidArgumentException::class);
    }
    expect(fn () => new RenderedExport(ExportFormat::Json, str_repeat('a', 17), new ExportLimits(fileBytes: 16)))
        ->toThrow(ContractViolation::class);
    expect(fn () => new RenderedExport(ExportFormat::Csv, "\xff"))->toThrow(ContractViolation::class);
});

it('qualifies only an explicitly private non-serving local filesystem profile', function () {
    expect($this->artifactStore->qualified())->toBeFalse();
    $private = ['visibility' => 'private', 'throw' => true, 'serve' => false];
    foreach ([
        [[], true],
        [['visibility' => 'public'], false],
        [['serve' => true], false],
        [['url' => 'https://storage.example.test'], false],
        [['throw' => false], false],
    ] as [$override, $expected]) {
        $disk = new FilesystemAdapter($this->artifactDisk->getDriver(), $this->artifactDisk->getAdapter(), $override + $private);
        expect((new EncryptedArtifactStore($disk, $this->artifactCipher))->qualified())->toBe($expected);
    }
});

it('reports an unacknowledged write explicitly instead of returning successful storage', function () {
    $disk = Mockery::mock(FilesystemContract::class);
    $disk->shouldReceive('exists')->once()->andReturn(false);
    $disk->shouldReceive('put')->once()->andReturn(false);
    $disk->shouldNotReceive('readStream');
    $store = new EncryptedArtifactStore($disk, $this->artifactCipher);
    expect(fn () => $store->put($this->artifactId, new RenderedExport(ExportFormat::Json, '{}')))
        ->toThrow(ArtifactWriteUncertain::class);
});
