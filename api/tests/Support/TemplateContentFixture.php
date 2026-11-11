<?php

namespace Tests\Support;

use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\File;

/**
 * A throwaway client/data/templates directory, bound as the API's reader, so a
 * test decides which templates are owned, local or Hebrew overlays instead of
 * inheriting whatever the repo holds today. Shapes: client/data/templates/README.md.
 */
final class TemplateContentFixture
{
    public readonly string $root;

    private function __construct()
    {
        $this->root = sys_get_temp_dir() . '/formy-template-content-' . bin2hex(random_bytes(6));
        File::ensureDirectoryExists($this->root . '/content');
        File::ensureDirectoryExists($this->root . '/covers');
    }

    public static function bind(): self
    {
        $fixture = new self();
        app()->instance(TemplateContentFiles::class, new TemplateContentFiles($fixture->root));

        return $fixture;
    }

    /** Hebrew overlays: templates the API may proxy from upstream. */
    public function overlay(string ...$slugs): self
    {
        foreach ($slugs as $slug) {
            $this->write("content/{$slug}.json", ['schema' => 1, 'he' => ['name' => "תבנית {$slug}"]]);
        }

        return $this;
    }

    /** A local template: its whole record under "fallback". */
    public function local(array $record, ?int $order = null): self
    {
        return $this->write("content/{$record['slug']}.json", [
            'schema' => 1,
            'he' => [],
            'fallback' => $record,
            ...($order === null ? [] : ['local_order' => $order]),
        ]);
    }

    /** An owned template ("origin": "formy"). */
    public function owned(array $template, string $replaced = 'upstream_proxy', string $revampedAt = '2026-10-14', ?int $order = null): self
    {
        return $this->write("content/{$template['slug']}.json", [
            'schema' => 1,
            'origin' => 'formy',
            'replaced' => $replaced,
            'revamped_at' => $revampedAt,
            'template' => $template,
            ...($order === null ? [] : ['local_order' => $order]),
        ]);
    }

    public function cover(string $slug, string $version): self
    {
        return $this->write("covers/{$slug}.json", [
            'schema' => 1, 'slug' => $slug, 'version' => $version, 'alt' => 'כריכה', 'bytes' => [],
        ]);
    }

    public function raw(string $path, string $contents): self
    {
        file_put_contents("{$this->root}/{$path}", $contents);

        return $this;
    }

    public function delete(): void
    {
        File::deleteDirectory($this->root);
    }

    private function write(string $path, array $data): self
    {
        return $this->raw($path, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    }
}
