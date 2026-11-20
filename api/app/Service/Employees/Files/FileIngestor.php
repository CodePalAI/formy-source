<?php

namespace App\Service\Employees\Files;

use App\Jobs\Employees\ExtractEmployeeFile;
use App\Jobs\Employees\FileEmployeeBundle;
use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\User;
use App\Service\AI\Documents\PdfPageTool;
use App\Service\AI\DocumentText\DocumentTextExtractors;
use App\Service\Employees\CaseStatus;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeStorage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Takes a file into an employee file: checks it, keeps the original, stores a
 * JPEG and a thumbnail per page, wraps photos into a PDF, and either files it
 * where the uploader said (`item`) or hands it to smart filing (`bundle`).
 *
 * The browser does the heavy part: it renders a PDF's pages to JPEG and reads
 * their text (pdf.js), and turns a phone photo upright. The server trusts none
 * of it blindly - page images must be real JPEGs within limits - and makes
 * what the browser did not send: a page for a photo with GD, the text of a
 * Word file. It renders no PDF itself (the stack has no rasteriser), so a PDF
 * that arrives without page images keeps pages without an image, shown as a
 * document tile.
 */
class FileIngestor
{
    public const INTENT_ITEM = 'item';

    public const INTENT_BUNDLE = 'bundle';

    public const PAGE_IMAGE_MAX_BYTES = 3 * 1024 * 1024;

    private const TEXT_MAX_CHARS = 20_000;

    private const MIMES = [
        'pdf' => 'application/pdf',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png' => 'image/png',
        'webp' => 'image/webp',
        'heic' => 'image/heic',
        'heif' => 'image/heif',
        'doc' => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];

    public function __construct(
        private EmployeeStorage $storage,
        private PageImages $images,
        private PdfPageTool $pdfTool,
        private EmployeeAudit $audit,
    ) {
    }

    /**
     * Page images and text a browser prepared, from a multipart request's
     * `pages[i][image|text|width|height]`.
     *
     * @return list<array{image: ?string, text: ?string}>
     */
    public static function clientPages(mixed $pages): array
    {
        if (! is_array($pages)) {
            return [];
        }

        $out = [];
        foreach (array_values($pages) as $page) {
            if (! is_array($page)) {
                continue;
            }
            $image = $page['image'] ?? null;
            $out[] = [
                'image' => $image instanceof UploadedFile && $image->isValid() ? (string) file_get_contents($image->getRealPath()) : null,
                'text' => is_string($page['text'] ?? null) ? $page['text'] : null,
            ];
        }

        return $out;
    }

    public function ingestUpload(EmployeeCase $case, UploadedFile $upload, array $options = []): EmployeeFile
    {
        if (! $upload->isValid()) {
            throw new FileRejected(FileRejected::EMPTY);
        }
        $this->assertSize((int) $upload->getSize());

        return $this->ingest($case, (string) file_get_contents($upload->getRealPath()), (string) $upload->getClientOriginalName(), $options);
    }

    /**
     * @param  array{intent?: string, item?: ?EmployeeCaseItem, part_key?: ?string, source?: string, user?: ?User,
     *               pages?: list<array{image: ?string, text: ?string}>, dispatch?: bool, audit?: bool, request?: mixed}  $options
     */
    public function ingest(EmployeeCase $case, string $bytes, string $originalName, array $options = []): EmployeeFile
    {
        $intent = ($options['intent'] ?? self::INTENT_ITEM) === self::INTENT_BUNDLE ? self::INTENT_BUNDLE : self::INTENT_ITEM;
        $item = $options['item'] ?? null;
        $source = in_array($options['source'] ?? null, [EmployeeFile::SOURCE_HIRE, EmployeeFile::SOURCE_HR, EmployeeFile::SOURCE_SAMPLE], true)
            ? $options['source'] : EmployeeFile::SOURCE_HIRE;
        $user = $options['user'] ?? null;
        $clientPages = array_values($options['pages'] ?? []);

        if ($intent === self::INTENT_ITEM && (! $item instanceof EmployeeCaseItem || (int) $item->case_id !== (int) $case->id)) {
            throw new \InvalidArgumentException('An item upload needs an item of this case.');
        }

        if ($bytes === '') {
            throw new FileRejected(FileRejected::EMPTY);
        }
        $this->assertSize(strlen($bytes));

        $name = self::cleanName($originalName);
        $extension = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $kind = $this->kind($bytes, $name, $extension);
        $maxPages = max(1, (int) config('employees.uploads.max_pages', 40));

        if (count($clientPages) > $maxPages) {
            throw new FileRejected(FileRejected::TOO_MANY_PAGES, ['max' => $maxPages]);
        }
        foreach ($clientPages as $page) {
            $image = $page['image'] ?? null;
            if ($image === null) {
                continue;
            }
            $dimensions = PageImages::dimensions($image);
            if (strlen($image) > self::PAGE_IMAGE_MAX_BYTES || $dimensions === null || ! $dimensions['jpeg']) {
                throw new FileRejected(FileRejected::BAD_PAGE_IMAGE);
            }
        }

        $pageCount = match ($kind) {
            'pdf' => $this->pdfPageCount($bytes) ?? max(1, count($clientPages)),
            default => 1,
        };
        if ($pageCount > $maxPages) {
            throw new FileRejected(FileRejected::TOO_MANY_PAGES, ['max' => $maxPages]);
        }

        $file = new EmployeeFile();
        $file->id = (string) Str::uuid();
        $file->forceFill([
            'workspace_id' => $case->workspace_id,
            'case_id' => $case->id,
            'item_id' => $intent === self::INTENT_ITEM ? $item->id : null,
            'part_key' => $intent === self::INTENT_ITEM ? self::partKey($item, $options['part_key'] ?? null) : null,
            'source' => $source,
            'uploaded_by' => $user?->id,
            'original_name' => $name,
            'mime' => self::MIMES[$extension],
            'size' => strlen($bytes),
            'sha256' => hash('sha256', $bytes),
            'path' => '',
            'page_count' => $pageCount,
            'status' => EmployeeFile::STATUS_PROCESSING,
        ]);

        $prefix = $this->storage->filePrefix($file);

        try {
            $file->path = $prefix . '/original.' . $extension;
            $this->storage->put($file->path, $bytes);
            $file->save();

            $pages = $this->pages($file, $kind, $bytes, $name, $pageCount, $clientPages);
            $file->pdf_path = $this->pdf($file, $kind, $pages);

            foreach ($pages as $page) {
                $record = [
                    'file_id' => $file->id,
                    'case_id' => $case->id,
                    'page_number' => $page['number'],
                    'image_path' => $page['image_path'],
                    'thumb_path' => $page['thumb_path'],
                    'width' => $page['width'],
                    'height' => $page['height'],
                    'text' => $page['text'],
                ];
                if ($intent === self::INTENT_ITEM) {
                    $record += [
                        'item_id' => $item->id,
                        'part_key' => $file->part_key,
                        'classification' => ['key' => TextClassifier::keyOf($item->documentType), 'confidence' => 1.0, 'source' => EmployeeFilePage::SOURCE_DECLARED],
                        'confirmed_at' => now(),
                        'confirmed_by' => $user?->id,
                    ];
                }
                EmployeeFilePage::query()->create($record);
            }

            if ($intent === self::INTENT_ITEM) {
                $file->forceFill(['status' => EmployeeFile::STATUS_FILED, 'filed_at' => now()]);
            }
            $file->save();
        } catch (Throwable $exception) {
            $this->discard($file, $prefix);

            throw $exception;
        }

        if ($options['audit'] ?? true) {
            $meta = ['intent' => $intent, 'pages' => $pageCount, 'kind' => $kind, 'source' => $source];
            if ($intent === self::INTENT_ITEM) {
                $meta += ['document' => $item->documentType->name, 'index_number' => $item->documentType->index_number];
            }
            $this->audit->record(
                $case->workspace_id,
                $case,
                'file.uploaded',
                $meta,
                $user,
                $user === null ? ($source === EmployeeFile::SOURCE_SAMPLE ? EmployeeEvent::ACTOR_SYSTEM : EmployeeEvent::ACTOR_HIRE) : EmployeeEvent::ACTOR_USER,
                'file',
                $file->id,
            );
        }

        if ($options['dispatch'] ?? true) {
            $this->dispatch($file, $intent);
        }

        return $file->refresh();
    }

    public function dispatch(EmployeeFile $file, string $intent): void
    {
        try {
            if ($intent === self::INTENT_BUNDLE) {
                FileEmployeeBundle::dispatch($file->id);
            } else {
                ExtractEmployeeFile::dispatch($file->id);
            }
        } catch (Throwable $exception) {
            // The upload is kept either way; a bundle that could not be queued
            // is left for HR to file by hand.
            Log::warning('Employee file could not be queued for filing', ['exception' => $exception::class, 'file_id' => $file->id]);
            if ($intent === self::INTENT_BUNDLE) {
                $file->forceFill(['status' => EmployeeFile::STATUS_FAILED])->save();
            }
        }
    }

    /** The items a file's pages are filed into (and the item it was uploaded for). */
    public function itemsOf(EmployeeFile $file): Collection
    {
        $ids = EmployeeFilePage::query()->where('file_id', $file->id)->whereNotNull('item_id')->pluck('item_id')
            ->push($file->item_id)->filter()->map(fn ($id) => (int) $id)->unique()->values();

        return $ids->isEmpty() ? collect() : EmployeeCaseItem::query()->with('documentType')->whereIn('id', $ids)->get();
    }

    /**
     * Removes an upload on HR's or the hire's word. An item left with no page
     * that was waiting for review goes back to missing, so nothing is
     * reviewed without its document. Approved items are never touched: the
     * caller refuses those first.
     *
     * @return Collection<int, EmployeeCaseItem> the items that held the file
     */
    public function remove(EmployeeFile $file, ?User $by): Collection
    {
        $case = EmployeeCase::query()->findOrFail($file->case_id);
        $items = $this->itemsOf($file);
        $pageCount = EmployeeFilePage::query()->where('file_id', $file->id)->count();
        $intent = $file->item_id !== null ? self::INTENT_ITEM : self::INTENT_BUNDLE;
        $fileId = $file->id;

        $reset = 0;
        DB::transaction(function () use ($file, $items, $case, &$reset) {
            $this->delete($file);

            foreach ($items as $item) {
                $item->setRelation('case', $case);
                $holdsPages = $item->documentType?->kind === EmployeeDocumentType::KIND_UPLOAD
                    || ($item->documentType?->kind === EmployeeDocumentType::KIND_PENSION && ($item->data['mode'] ?? null) !== 'choose');
                $left = EmployeeFilePage::query()->where('item_id', $item->id)->where('ignored', false)->exists();
                if ($holdsPages && ! $left && in_array($item->state, [EmployeeCaseItem::STATE_SUBMITTED, EmployeeCaseItem::STATE_REVIEW], true)) {
                    $item->forceFill([
                        'state' => EmployeeCaseItem::STATE_MISSING,
                        'submitted_at' => null,
                        'data' => $item->documentType->kind === EmployeeDocumentType::KIND_PENSION ? null : $item->data,
                    ])->save();
                    $reset++;
                }
            }
        });

        $this->audit->record($case->workspace_id, $case, 'file.deleted', [
            'intent' => $intent,
            'pages' => $pageCount,
            'items_reopened' => $reset,
        ], $by, $by === null ? EmployeeEvent::ACTOR_HIRE : EmployeeEvent::ACTOR_USER, 'file', $fileId);

        if ($reset > 0) {
            CaseStatus::refresh($case);
        }
        if ($by === null) {
            $case->forceFill(['last_hire_activity_at' => now()])->save();
        }

        return $items->map(fn (EmployeeCaseItem $item) => $item->refresh()->load('documentType'));
    }

    /** Deletes a file, its pages and everything stored for it. */
    public function delete(EmployeeFile $file): void
    {
        $prefix = $this->storage->filePrefix($file);
        EmployeeFilePage::query()->where('file_id', $file->id)->delete();
        $file->delete();
        try {
            $this->storage->deleteDirectory($prefix);
        } catch (Throwable $exception) {
            Log::warning('Employee file storage could not be removed', ['exception' => $exception::class, 'file_id' => $file->id]);
        }
    }

    private function assertSize(int $size): void
    {
        $maxMb = max(1, (int) config('employees.uploads.max_file_mb', 25));
        if ($size > $maxMb * 1024 * 1024) {
            throw new FileRejected(FileRejected::TOO_LARGE, ['mb' => $maxMb]);
        }
    }

    /** pdf | image | heic | doc, by the extension and confirmed by the bytes. */
    private function kind(string $bytes, string $name, string $extension): string
    {
        $allowed = array_map('strtolower', (array) config('employees.uploads.mimes', []));
        if ($extension === '' || ! in_array($extension, $allowed, true) || ! isset(self::MIMES[$extension])) {
            throw new FileRejected(FileRejected::BAD_TYPE);
        }

        $kind = match ($extension) {
            'pdf' => str_starts_with(ltrim(substr($bytes, 0, 1024)), '%PDF') ? 'pdf' : null,
            'jpg', 'jpeg', 'png', 'webp' => PageImages::dimensions($bytes) !== null ? 'image' : null,
            'heic', 'heif' => substr($bytes, 4, 4) === 'ftyp' ? 'heic' : null,
            'doc', 'docx' => DocumentTextExtractors::canonicalMimeForContents($bytes, $name) !== null ? 'doc' : null,
            default => null,
        };

        if ($kind === null) {
            throw new FileRejected(FileRejected::BAD_TYPE);
        }

        return $kind;
    }

    private function pdfPageCount(string $bytes): ?int
    {
        $path = tempnam(sys_get_temp_dir(), 'emp-count-');
        if ($path === false) {
            return PdfPageTool::countPagesInBytes($bytes);
        }

        try {
            file_put_contents($path, $bytes);

            return $this->pdfTool->pageCount($path);
        } finally {
            @unlink($path);
        }
    }

    /**
     * @param  list<array{image: ?string, text: ?string}>  $clientPages
     * @return list<array{number: int, image_path: ?string, thumb_path: ?string, width: ?int, height: ?int, text: ?string, jpeg: ?string}>
     */
    private function pages(EmployeeFile $file, string $kind, string $bytes, string $name, int $pageCount, array $clientPages): array
    {
        $prefix = $this->storage->filePrefix($file);
        $maxPx = max(200, (int) config('employees.uploads.page_max_px', 2000));
        $thumbPx = max(80, (int) config('employees.uploads.thumb_max_px', 480));

        $docText = null;
        if ($kind === 'doc') {
            try {
                $docText = DocumentTextExtractors::extract($bytes, (string) $file->mime, $name)?->text;
            } catch (Throwable) {
                $docText = null;
            }
        }

        $pages = [];
        for ($number = 1; $number <= $pageCount; $number++) {
            $client = $clientPages[$number - 1] ?? null;
            $jpeg = null;

            if (is_string($client['image'] ?? null)) {
                $jpeg = $this->images->fit($client['image'], $maxPx);
            } elseif ($kind === 'image' && $number === 1) {
                $jpeg = $this->images->normalize($bytes, $maxPx)['bytes'] ?? null;
            }

            $text = $kind === 'doc' ? $docText : ($client['text'] ?? null);
            $text = is_string($text) ? trim(mb_substr($text, 0, self::TEXT_MAX_CHARS)) : null;

            $page = ['number' => $number, 'image_path' => null, 'thumb_path' => null, 'width' => null, 'height' => null, 'text' => $text !== '' ? $text : null, 'jpeg' => null];

            if ($jpeg !== null && ($dimensions = PageImages::dimensions($jpeg)) !== null) {
                $page['image_path'] = "{$prefix}/pages/{$number}.jpg";
                $this->storage->put($page['image_path'], $jpeg);
                $thumb = $this->images->thumbnail($jpeg, $thumbPx);
                if ($thumb !== null) {
                    $page['thumb_path'] = "{$prefix}/thumbs/{$number}.jpg";
                    $this->storage->put($page['thumb_path'], $thumb);
                }
                $page['width'] = $dimensions['width'];
                $page['height'] = $dimensions['height'];
                $page['jpeg'] = $jpeg;
            }

            $pages[] = $page;
        }

        return $pages;
    }

    /** The PDF a download serves: the original PDF, or the photos wrapped into one. */
    private function pdf(EmployeeFile $file, string $kind, array $pages): ?string
    {
        if ($kind === 'pdf') {
            return $file->path;
        }

        $jpegs = array_values(array_filter(array_column($pages, 'jpeg')));
        if ($kind === 'doc' || $jpegs === []) {
            return null;
        }

        $path = $this->storage->filePrefix($file) . '/document.pdf';
        $this->storage->put($path, JpegPdfWriter::write($jpegs));

        return $path;
    }

    private function discard(EmployeeFile $file, string $prefix): void
    {
        try {
            if ($file->exists) {
                EmployeeFilePage::query()->where('file_id', $file->id)->delete();
                $file->delete();
            }
            $this->storage->deleteDirectory($prefix);
        } catch (Throwable) {
            // Best effort; the workspace cleanup sweeps whatever is left.
        }
    }

    private static function partKey(EmployeeCaseItem $item, ?string $partKey): ?string
    {
        $parts = collect($item->documentType->parts ?? [])->pluck('key')->filter()->map(fn ($k) => (string) $k)->values()->all();
        if ($partKey !== null && in_array($partKey, $parts, true)) {
            return $partKey;
        }

        return count($parts) === 1 ? $parts[0] : null;
    }

    /** The name as the uploader called it, without a path or control characters, at most 200 characters. */
    public static function cleanName(string $name): string
    {
        $name = basename(str_replace('\\', '/', $name));
        $name = preg_replace('/[\x00-\x1F\x7F]+/u', '', $name) ?? '';
        $name = trim($name);
        if ($name === '' || $name === '.' || $name === '..') {
            $name = 'file';
        }
        if (mb_strlen($name) > 200) {
            $extension = pathinfo($name, PATHINFO_EXTENSION);
            $name = mb_substr(pathinfo($name, PATHINFO_FILENAME), 0, 190) . ($extension !== '' ? '.' . $extension : '');
        }

        return $name;
    }
}
