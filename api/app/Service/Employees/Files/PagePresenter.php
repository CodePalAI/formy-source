<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Service\Employees\EmployeeStorage;

/**
 * JSON shapes of uploaded files and their pages (contract §2.5 for the
 * console, §2.16 for the hire's portal). Image links are short-lived signed
 * URLs; nothing here reads a file's content.
 *
 * Shared: CasePresenter (BE-core) uses it for an item's files and pages, the
 * unfiled tray and the bundles list.
 */
class PagePresenter
{
    /** Signed links to page images live this long (minutes). */
    public const URL_MINUTES = 10;

    public function __construct(private EmployeeStorage $storage)
    {
    }

    /** A page as HR sees it (§2.5). */
    public function page(EmployeeFilePage $page): array
    {
        return [
            'id' => $page->id,
            'file_id' => $page->file_id,
            'item_id' => $page->item_id,
            'page_number' => $page->page_number,
            'thumb_url' => $this->url($page->thumb_path ?: $page->image_path),
            'image_url' => $this->url($page->image_path),
            'width' => $page->width,
            'height' => $page->height,
            'part_key' => $page->part_key,
            'classification' => self::classification($page),
            'extracted' => self::extracted($page),
            'warnings' => self::warnings($page),
            'confirmed' => $page->confirmed_at !== null,
            'ignored' => (bool) $page->ignored,
        ];
    }

    /** @param iterable<EmployeeFilePage> $pages */
    public function pages(iterable $pages): array
    {
        $out = [];
        foreach ($pages as $page) {
            $out[] = $this->page($page);
        }

        return $out;
    }

    /** An uploaded file as HR sees it (§2.5). */
    public function file(EmployeeFile $file): array
    {
        return [
            'id' => $file->id,
            'item_id' => $file->item_id,
            'original_name' => $file->original_name,
            'mime' => $file->mime,
            'size' => (int) $file->size,
            'page_count' => (int) $file->page_count,
            'part_key' => $file->part_key,
            'source' => $file->source,
            'status' => $file->status,
            'created_at' => $file->created_at?->toIso8601String(),
        ];
    }

    /** A bundle ("everything in one file") in the case's bundle list (§2.5). */
    public function bundle(EmployeeFile $file): array
    {
        return [
            'id' => $file->id,
            'original_name' => $file->original_name,
            'page_count' => (int) $file->page_count,
            'status' => $file->status,
            'created_at' => $file->created_at?->toIso8601String(),
            'source' => $file->source,
        ];
    }

    /** A file as the hire sees it in the portal (§2.16). */
    public function portalFile(EmployeeFile $file): array
    {
        $first = $file->relationLoaded('pages')
            ? $file->pages->sortBy('page_number')->first()
            : $file->pages()->first();

        return [
            'id' => $file->id,
            'item_id' => $file->item_id,
            'original_name' => $file->original_name,
            'mime' => $file->mime,
            'size' => (int) $file->size,
            'page_count' => (int) $file->page_count,
            'part_key' => $file->part_key,
            'status' => $file->status,
            'thumb_url' => $first ? $this->url($first->thumb_path ?: $first->image_path) : null,
        ];
    }

    /** A page as the hire sees it while confirming a bundle's filing (§2.16). */
    public function portalPage(EmployeeFilePage $page): array
    {
        return [
            'id' => $page->id,
            'page_number' => $page->page_number,
            'thumb_url' => $this->url($page->thumb_path ?: $page->image_path),
            'item_id' => $page->item_id,
            'part_key' => $page->part_key,
            'classification' => self::classification($page),
            'confirmed' => $page->confirmed_at !== null,
        ];
    }

    /** @return array{key: ?string, confidence: ?float, source: ?string}|null */
    public static function classification(EmployeeFilePage $page): ?array
    {
        $c = $page->classification;
        if (! is_array($c) || $c === []) {
            return null;
        }

        return [
            'key' => isset($c['key']) && is_string($c['key']) ? $c['key'] : null,
            'confidence' => isset($c['confidence']) && is_numeric($c['confidence']) ? round((float) $c['confidence'], 2) : null,
            'source' => isset($c['source']) && is_string($c['source']) ? $c['source'] : null,
        ];
    }

    /** Extracted values, as an object (`{}` when there are none). */
    public static function extracted(EmployeeFilePage $page): array|\stdClass
    {
        $e = $page->extracted;
        if (! is_array($e)) {
            return new \stdClass();
        }
        $e = array_filter($e, fn ($v) => $v !== null && $v !== '');

        return $e === [] ? new \stdClass() : $e;
    }

    /** @return list<string> warning codes, e.g. id_mismatch */
    public static function warnings(EmployeeFilePage $page): array
    {
        $codes = [];
        foreach ((array) ($page->warnings ?? []) as $w) {
            $code = is_array($w) ? ($w['code'] ?? null) : $w;
            if (is_string($code) && $code !== '' && ! in_array($code, $codes, true)) {
                $codes[] = $code;
            }
        }

        return $codes;
    }

    private function url(?string $path): ?string
    {
        if (! is_string($path) || $path === '' || ! EmployeeStorage::isKey($path)) {
            return null;
        }

        return $this->storage->temporaryUrl($path, null, self::URL_MINUTES);
    }
}
