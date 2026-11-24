<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\EngineFile;

/**
 * Page images of one version for the document page, rendered once by the
 * engine (`/v1/render`, 110 dpi, up to ten pages) and kept beside the
 * version: a version never changes, so neither do its pictures.
 */
class StudioPageRenderer
{
    public const MAX_PAGES = 10;

    private const DPI = 110;

    public function __construct(
        private DocsEngineClient $engine,
        private StudioStorage $storage,
    ) {
    }

    /**
     * @return list<array{page: int, url: string, width: ?int, height: ?int}>
     */
    public function pages(StudioDocument $document, StudioDocumentVersion $version): array
    {
        $manifestPath = $this->path($document, $version, 'manifest.json');
        $manifest = $this->storage->exists($manifestPath)
            ? json_decode($this->storage->get($manifestPath), true)
            : null;

        if (! is_array($manifest) || $manifest === [] || ! $this->allStored($document, $version, $manifest)) {
            $manifest = $this->render($document, $version);
            $this->storage->put($manifestPath, json_encode($manifest));
        }

        return array_values(array_map(fn (array $page) => [
            'page' => (int) $page['page'],
            'url' => $this->storage->temporaryUrl($this->path($document, $version, 'p' . (int) $page['page'] . '.png'), null, 60)['url'],
            'width' => isset($page['width']) ? (int) $page['width'] : null,
            'height' => isset($page['height']) ? (int) $page['height'] : null,
        ], $manifest));
    }

    /**
     * @return list<array{page: int, width: ?int, height: ?int}>
     */
    private function render(StudioDocument $document, StudioDocumentVersion $version): array
    {
        $count = max(1, min(self::MAX_PAGES, (int) ($version->page_count ?? $document->page_count ?? 1)));
        $response = $this->engine->render(
            EngineFile::fromVersion($version, StudioStorage::safeFilename($document->original_filename, $version->format)),
            range(1, $count),
            self::DPI,
        );

        $manifest = [];
        foreach ((array) ($response['pages'] ?? []) as $page) {
            $bytes = is_string($page['png_b64'] ?? null) ? base64_decode($page['png_b64'], true) : false;
            if (! is_array($page) || ! is_string($bytes) || $bytes === '') {
                continue;
            }

            $number = (int) ($page['page'] ?? (count($manifest) + 1));
            $this->storage->put($this->path($document, $version, 'p' . $number . '.png'), $bytes);
            $size = @getimagesizefromstring($bytes);

            $manifest[] = [
                'page' => $number,
                'width' => isset($page['width']) ? (int) $page['width'] : ($size[0] ?? null),
                'height' => isset($page['height']) ? (int) $page['height'] : ($size[1] ?? null),
            ];
        }

        return $manifest;
    }

    private function allStored(StudioDocument $document, StudioDocumentVersion $version, array $manifest): bool
    {
        foreach ($manifest as $page) {
            if (! is_array($page) || ! $this->storage->exists($this->path($document, $version, 'p' . (int) ($page['page'] ?? 0) . '.png'))) {
                return false;
            }
        }

        return true;
    }

    private function path(StudioDocument $document, StudioDocumentVersion $version, string $file): string
    {
        return sprintf('studio/%d/%s/v%d/pages/%s', $document->workspace_id, $document->id, $version->number, $file);
    }
}
