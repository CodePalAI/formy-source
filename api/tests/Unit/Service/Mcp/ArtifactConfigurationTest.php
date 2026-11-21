<?php

use App\Service\Mcp\Artifacts\McpArtifactConfiguration;
use App\Service\Mcp\Exports\ExportLimits;
use Illuminate\Config\Repository;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Contracts\Filesystem\Factory;

function mcpArtifactConfigurationFixture(array $changes = []): McpArtifactConfiguration
{
    $config = new Repository([
        'mcp' => ['formy' => ['artifacts' => [
            'disk' => 'mcp-private',
            'limits' => [
                'rows' => 500, 'snapshot_bytes' => 65536, 'file_bytes' => 262144,
                'active_per_connection' => 10, 'retention_seconds' => 3600,
            ],
        ]]],
        'filesystems' => ['default' => 'public', 'disks' => ['mcp-private' => [
            'driver' => 'local', 'root' => '/srv/formy-private',
            'visibility' => 'private', 'directory_visibility' => 'private', 'serve' => false, 'throw' => true,
        ]]],
    ]);
    $config->set($changes);

    return new McpArtifactConfiguration($config);
}

it('reads explicit private storage and fixed export limits without filesystem access', function () {
    $configuration = mcpArtifactConfigurationFixture();
    expect($configuration->diskName())->toBe('mcp-private')
        ->and($configuration->limits())->toEqual(new ExportLimits());
});

it('never uses the default filesystem when artifact storage is absent', function () {
    $configuration = mcpArtifactConfigurationFixture(['mcp.formy.artifacts.disk' => null]);
    $storage = Mockery::mock(Factory::class);
    $storage->shouldNotReceive('disk');
    expect($configuration->diskName())->toBeNull()
        ->and(fn () => $configuration->store($storage, Mockery::mock(Encrypter::class), new ExportLimits()))
        ->toThrow(LogicException::class);
});

it('rejects unsupported disk names instead of interpreting paths or config selectors', function (mixed $value) {
    expect(fn () => mcpArtifactConfigurationFixture(['mcp.formy.artifacts.disk' => $value])->diskName())
        ->toThrow(InvalidArgumentException::class);
})->with(['', false, 1, [[]], '../private', 'disk.root', 'mcp-private ', 'mcp-private'.PHP_EOL, str_repeat('a', 65)]);

it('rejects unsafe or unqualified filesystem settings before opening a disk', function (array $changes) {
    $storage = Mockery::mock(Factory::class);
    $storage->shouldNotReceive('disk');
    $configuration = mcpArtifactConfigurationFixture($changes);

    expect(fn () => $configuration->store($storage, Mockery::mock(Encrypter::class), new ExportLimits()))
        ->toThrow(InvalidArgumentException::class);
})->with([
    [['filesystems.disks.mcp-private' => null]],
    [['filesystems.disks.mcp-private.driver' => 's3']],
    [['filesystems.disks.mcp-private.visibility' => 'public']],
    [['filesystems.disks.mcp-private.directory_visibility' => 'public']],
    [['filesystems.disks.mcp-private.serve' => true]],
    [['filesystems.disks.mcp-private.serve' => null]],
    [['filesystems.disks.mcp-private.url' => 'https://public.example.test']],
    [['filesystems.disks.mcp-private.throw' => false]],
    [['filesystems.disks.mcp-private.links' => 'skip']],
    [['filesystems.disks.mcp-private.root' => 'relative']],
    [['filesystems.disks.mcp-private.root' => '/']],
    [['filesystems.disks.mcp-private.root' => '/srv/private/..']],
    [['filesystems.disks.mcp-private.permissions' => null]],
    [['filesystems.disks.mcp-private.permissions.file' => 'invalid']],
    [['filesystems.disks.mcp-private.permissions.dir' => false]],
    [['filesystems.disks.mcp-private.permissions.file.private' => null]],
    [['filesystems.disks.mcp-private.root' => []]],
    [['filesystems.disks.mcp-private.root' => "/private\0invalid"]],
    [['filesystems.disks.mcp-private.permissions.file.private' => 0644]],
    [['filesystems.disks.mcp-private.permissions.dir.private' => 0755]],
    [['filesystems.disks.mcp-private.permissions' => 'invalid']],
]);

it('retains the canonical finite export limits without type coercion or clamping', function (string $name, mixed $value) {
    expect(fn () => mcpArtifactConfigurationFixture(['mcp.formy.artifacts.limits.'.$name => $value])->limits())
        ->toThrow(InvalidArgumentException::class);
})->with([
    ['rows', 0], ['rows', 501], ['rows', '500'], ['rows', 1.5], ['rows', true],
    ['snapshot_bytes', 65537], ['file_bytes', 262145],
    ['active_per_connection', 11], ['retention_seconds', 3601], ['file_bytes', null],
]);

it('rejects different storage and module limits before opening the disk', function () {
    $storage = Mockery::mock(Factory::class);
    $storage->shouldNotReceive('disk');

    expect(fn () => mcpArtifactConfigurationFixture()->store(
        $storage,
        Mockery::mock(Encrypter::class),
        new ExportLimits(rows: 1),
    ))->toThrow(LogicException::class);
});
