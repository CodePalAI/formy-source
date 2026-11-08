<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeContractType;
use App\Service\AI\Documents\PdfPageTool;
use App\Service\AI\DocumentText\DocumentTextExtractors;
use App\Service\Employees\EmployeeStorage;
use Illuminate\Http\UploadedFile;
use Throwable;

/**
 * A contract type's own file (§2.12): the original, the page images the
 * browser rendered (the hire reads the contract as these, with the values in
 * the spots), the text, and ContractReader's proposal.
 *
 * Stored privately at `employees/{ws}/contract-types/{id}/`.
 */
class ContractFiles
{
    public const EXTENSIONS = ['pdf', 'doc', 'docx'];

    public const MAX_MB = 20;

    public const MAX_PAGES = 20;

    private const MIMES = [
        'pdf' => 'application/pdf',
        'doc' => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];

    private const TEXT_MAX_CHARS = 60000;

    public function __construct(
        private EmployeeStorage $storage,
        private PageImages $images,
        private PdfPageTool $pdfTool,
        private ContractReader $reader,
    ) {
    }

    public function prefix(EmployeeContractType $type): string
    {
        return $this->storage->workspacePrefix((int) $type->workspace_id) . '/contract-types/' . $type->id;
    }

    /**
     * Stores the file on the type (replacing any earlier one) and records the
     * proposal read from it.
     *
     * @param  list<string>  $pageImages  JPEG bytes, one per page, in order
     * @param  list<array<string, mixed>>  $spots  the browser's spot proposals
     *
     * @throws FileRejected
     */
    public function attach(EmployeeContractType $type, UploadedFile $upload, ?string $text, array $pageImages, array $spots): EmployeeContractType
    {
        if (! $upload->isValid()) {
            throw new FileRejected(FileRejected::EMPTY);
        }
        if ((int) $upload->getSize() > self::MAX_MB * 1024 * 1024) {
            throw new FileRejected(FileRejected::TOO_LARGE, ['mb' => self::MAX_MB]);
        }

        return $this->store($type, (string) file_get_contents($upload->getRealPath()), (string) $upload->getClientOriginalName(), $text, $pageImages, $spots);
    }

    /**
     * `$propose` false skips ContractReader (the sample set knows its values).
     *
     * @param  list<string>  $pageImages
     * @param  list<array<string, mixed>>  $spots
     *
     * @throws FileRejected
     */
    public function store(EmployeeContractType $type, string $bytes, string $originalName, ?string $text, array $pageImages, array $spots, bool $propose = true): EmployeeContractType
    {
        if ($bytes === '') {
            throw new FileRejected(FileRejected::EMPTY);
        }
        if (strlen($bytes) > self::MAX_MB * 1024 * 1024) {
            throw new FileRejected(FileRejected::TOO_LARGE, ['mb' => self::MAX_MB]);
        }
        $name = FileIngestor::cleanName($originalName);
        $extension = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $valid = match ($extension) {
            'pdf' => str_starts_with(ltrim(substr($bytes, 0, 1024)), '%PDF'),
            'doc', 'docx' => DocumentTextExtractors::canonicalMimeForContents($bytes, $name) !== null,
            default => false,
        };
        if (! $valid) {
            throw new FileRejected(FileRejected::BAD_TYPE);
        }
        if (count($pageImages) > self::MAX_PAGES) {
            throw new FileRejected(FileRejected::TOO_MANY_PAGES, ['max' => self::MAX_PAGES]);
        }
        foreach ($pageImages as $image) {
            if (! is_string($image) || strlen($image) > 3 * 1024 * 1024 || (PageImages::dimensions($image)['jpeg'] ?? false) !== true) {
                throw new FileRejected(FileRejected::BAD_PAGE_IMAGE);
            }
        }

        if ($extension !== 'pdf') {
            try {
                $text = DocumentTextExtractors::extract($bytes, self::MIMES[$extension], $name)?->text ?? $text;
            } catch (Throwable) {
                // The browser's text, if any, stands.
            }
        }
        $text = is_string($text) ? trim(mb_substr($text, 0, self::TEXT_MAX_CHARS)) : null;

        $prefix = $this->prefix($type);
        $this->storage->deleteDirectory($prefix);

        $original = $prefix . '/original.' . $extension;
        $this->storage->put($original, $bytes);

        $maxPx = max(200, (int) config('employees.uploads.page_max_px', 2000));
        $pages = [];
        foreach (array_values($pageImages) as $index => $image) {
            $jpeg = $this->images->fit($image, $maxPx);
            $dimensions = $jpeg !== null ? PageImages::dimensions($jpeg) : null;
            if ($jpeg === null || $dimensions === null) {
                continue;
            }
            $path = $prefix . '/pages/' . ($index + 1) . '.jpg';
            $this->storage->put($path, $jpeg);
            $pages[] = ['number' => $index + 1, 'path' => $path, 'width' => $dimensions['width'], 'height' => $dimensions['height']];
        }

        $pageCount = $extension === 'pdf' ? ($this->pdfPageCount($bytes) ?? count($pages)) : max(1, count($pages));

        $type->forceFill([
            'file_path' => $original,
            'file_name' => mb_substr($name, 0, 500),
            'file_mime' => self::MIMES[$extension],
            'file_size' => strlen($bytes),
            'pdf_path' => $extension === 'pdf' ? $original : null,
            'page_count' => $pageCount ?: null,
            'text_excerpt' => $text !== '' ? $text : null,
            // The column is jsonb; without a model cast it takes the encoded string.
            'pages' => $type->hasCast('pages') ? $pages : json_encode($pages, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'proposed' => $propose ? $this->reader->read($text, $name, (int) $type->workspace_id, $spots) : null,
        ])->save();

        return $type;
    }

    /** Removes the type's file and page images (the type itself stays). */
    public function forget(EmployeeContractType $type): void
    {
        try {
            $this->storage->deleteDirectory($this->prefix($type));
        } catch (Throwable) {
            // The workspace cleanup sweeps whatever is left.
        }
    }

    /** `GET contract-types/{id}/file`. */
    public function present(EmployeeContractType $type): array
    {
        $pages = \App\Service\Employees\CasePresenter::contractPageRows($type);

        return [
            'name' => $type->file_name,
            'mime' => $type->file_mime,
            'url' => $type->file_path !== null && $this->storage->exists($type->file_path)
                ? $this->storage->temporaryUrl($type->file_path, $type->file_name, 10)
                : null,
            'page_count' => $type->page_count,
            'pages' => array_map(fn (array $p) => [
                'number' => $p['number'],
                'image_url' => $this->storage->temporaryUrl($p['path'], null, 10),
                'width' => $p['width'],
                'height' => $p['height'],
            ], $pages),
        ];
    }

    private function pdfPageCount(string $bytes): ?int
    {
        $path = tempnam(sys_get_temp_dir(), 'emp-contract-');
        if ($path === false) {
            return PdfPageTool::countPagesInBytes($bytes);
        }
        try {
            file_put_contents($path, $bytes);

            return $this->pdfTool->pageCount($path) ?? PdfPageTool::countPagesInBytes($bytes);
        } catch (Throwable) {
            return PdfPageTool::countPagesInBytes($bytes);
        } finally {
            @unlink($path);
        }
    }
}
