<?php

namespace App\Service\Mcp\Artifacts;

use App\Service\Mcp\Exports\ExportLimits;
use Illuminate\Contracts\Config\Repository;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Contracts\Filesystem\Factory;
use Illuminate\Filesystem\FilesystemAdapter;
use InvalidArgumentException;
use LogicException;
use SplFileInfo;

final readonly class McpArtifactConfiguration
{
    public function __construct(private Repository $config)
    {
    }

    public function diskName(): ?string
    {
        $name = $this->config->get('mcp.formy.artifacts.disk');
        if ($name === null) {
            return null;
        }
        if (! is_string($name) || ! preg_match('/\A[a-z][a-z0-9_-]{0,63}\z/', $name)) {
            throw new InvalidArgumentException('MCP artifacts require an explicit named private local disk.');
        }
        $this->diskConfiguration($name);

        return $name;
    }

    public function limits(): ExportLimits
    {
        return new ExportLimits(
            rows: $this->integer('rows'),
            snapshotBytes: $this->integer('snapshot_bytes'),
            fileBytes: $this->integer('file_bytes'),
            activePerConnection: $this->integer('active_per_connection'),
            retentionSeconds: $this->integer('retention_seconds'),
        );
    }

    public function store(Factory $filesystems, Encrypter $encryption, ExportLimits $limits): EncryptedArtifactStore
    {
        $name = $this->diskName() ?? throw new LogicException('MCP artifact storage has not been explicitly configured.');
        if ($limits != $this->limits()) {
            throw new LogicException('MCP artifact storage requires the configured export limits.');
        }
        $disk = $filesystems->disk($name);
        $store = new EncryptedArtifactStore($disk, $encryption, $limits);
        if (! $store->qualified() || ! $disk instanceof FilesystemAdapter
            || $disk->getConfig() !== $this->diskConfiguration($name)) {
            throw new LogicException('MCP artifact storage does not match its qualified configuration.');
        }
        $root = new SplFileInfo($disk->getConfig()['root']);
        if (! $root->isDir() || $root->isLink() || ($root->getPerms() & 0777) !== 0700) {
            throw new LogicException('MCP artifact storage requires a private physical root directory.');
        }

        return $store;
    }

    private function diskConfiguration(string $name): array
    {
        $disk = $this->config->get('filesystems.disks.'.$name);
        if (! is_array($disk)
            || ($disk['driver'] ?? null) !== 'local'
            || ($disk['visibility'] ?? null) !== 'private'
            || ($disk['directory_visibility'] ?? null) !== 'private'
            || ($disk['serve'] ?? null) !== false
            || ($disk['url'] ?? null) !== null
            || ($disk['throw'] ?? null) !== true
            || ($disk['links'] ?? null) === 'skip'
            || ! is_string($disk['root'] ?? null)
            || strlen($disk['root']) > 4096
            || ! str_starts_with($disk['root'], DIRECTORY_SEPARATOR)
            || trim($disk['root'], DIRECTORY_SEPARATOR) === ''
            || preg_match('~(?:^|/)\.{1,2}(?:/|$)~', $disk['root'])
            || preg_match('/[\x00-\x1f\x7f]/', $disk['root'])
            || (array_key_exists('permissions', $disk) && ! $this->privatePermissions($disk['permissions']))) {
            throw new InvalidArgumentException('MCP artifacts require qualified private local storage without public serving.');
        }

        return $disk;
    }

    private function privatePermissions(mixed $permissions): bool
    {
        if (! is_array($permissions)) {
            return false;
        }
        foreach (['file' => 0600, 'dir' => 0700] as $type => $mode) {
            if (! array_key_exists($type, $permissions)) {
                continue;
            }
            if (! is_array($permissions[$type])
                || (array_key_exists('private', $permissions[$type]) && $permissions[$type]['private'] !== $mode)) {
                return false;
            }
        }

        return true;
    }

    private function integer(string $name): int
    {
        $value = $this->config->get('mcp.formy.artifacts.limits.'.$name);
        if (! is_int($value)) {
            throw new InvalidArgumentException('MCP artifact limits must be explicitly configured integers.');
        }

        return $value;
    }
}
