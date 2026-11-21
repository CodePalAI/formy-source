<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Closure;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * A quick template's header and footer taken from a file the organisation
 * already has: a PDF, a Word file, a picture, or a form in its library (its
 * current version). The file is kept privately next to what was read from
 * it; the engine finds the bands at the top and bottom of a page, and the
 * bands a person confirms are cut out as pictures the template prints on
 * every page. Bands are fractions of the page's height from its top.
 */
class StudioTemplateImports
{
    /** The files a header or footer may be taken from, read by their bytes. */
    public const FORMATS = ['pdf', 'docx', 'doc', 'png', 'jpg'];

    private const MANIFEST = 'manifest.json';

    public function __construct(
        private DocsEngineClient $engine,
        private StudioStorage $storage,
    ) {
    }

    /**
     * A new file, a library form, or a file read before, read at one of its
     * pages. A page read before answers from what was kept, with no drawing.
     *
     * @param  (Closure(): void)|null  $beforeDrawing  called before the engine is asked
     * @return array<string, mixed>
     */
    public function analyze(Workspace $workspace, User $user, ?UploadedFile $file, ?string $documentId, ?string $sourceId, int $page, ?Closure $beforeDrawing = null): array
    {
        $this->assertAvailable();
        $source = match (true) {
            $file !== null => $this->fromFile($workspace, $user, $file),
            $documentId !== null => $this->fromDocument($workspace, $user, $documentId),
            default => $this->source($workspace, (string) $sourceId),
        };
        $this->assertPage($source, $page);

        $kept = $this->storage->templateImportPath($workspace->id, $source['id'], "page-{$page}.json");
        if ($this->storage->exists($kept)) {
            $read = json_decode($this->storage->get($kept), true);
            if (is_array($read)) {
                return $this->answer($workspace, $source, $read);
            }
        }

        if ($beforeDrawing !== null) {
            $beforeDrawing();
        }
        try {
            $bands = $this->engine->analyzeBands($this->engineFile($source), $page, $source['form_code'] ?? null, $source['title'] ?? null);
        } catch (DocsEngineException $exception) {
            throw $this->refusal($exception, $page);
        }

        $png = base64_decode((string) ($bands['image']['png_b64'] ?? ''), true);
        if (! is_string($png) || ! str_starts_with($png, "\x89PNG")) {
            Log::warning('Studio template import: no page image', ['source_id' => $source['id'], 'page' => $page]);

            throw new HttpException(503, trans('studio.template.import.busy'));
        }
        $this->storage->put($this->storage->templateImportPath($workspace->id, $source['id'], "page-{$page}.png"), $png);

        $pageCount = max(1, (int) ($bands['page_count'] ?? 1));
        $read = [
            'page' => $page,
            'page_count' => $pageCount,
            // The file as it was given (a Word file stays Word, whatever the engine read it as).
            'format' => $source['format'],
            // A picture the engine takes as one banner (all header), rather than a page
            // with bands of its own (a scan, or a page saved as a picture).
            'banner' => ($bands['kind'] ?? null) === 'image',
            'width' => (int) ($bands['image']['width'] ?? 0),
            'height' => (int) ($bands['image']['height'] ?? 0),
            'page_size_pt' => [
                'width' => round((float) ($bands['page_size_pt']['width'] ?? 0), 1),
                'height' => round((float) ($bands['page_size_pt']['height'] ?? 0), 1),
            ],
            'header' => self::band($bands['header'] ?? null, true),
            'footer' => self::band($bands['footer'] ?? null, true),
            // What a crop would take out of the page (its page number, its form code, its
            // title), wherever the bands end up: the builder says it under each band.
            'removal_candidates' => self::candidates($bands['removal_candidates'] ?? $bands['candidates'] ?? []),
        ];
        $this->storage->put($kept, (string) json_encode($read, JSON_UNESCAPED_UNICODE));
        if (($source['page_count'] ?? null) !== $pageCount) {
            $source['page_count'] = $pageCount;
            $this->keep($workspace, $source);
        }

        return $this->answer($workspace, $source, $read);
    }

    /**
     * The bands a person confirmed, cut out of the page as pictures kept with
     * the template's other pictures, for `header_image_asset_id` and
     * `footer_image_asset_id`.
     *
     * @param  array<string, mixed>|null  $header
     * @param  array<string, mixed>|null  $footer
     * @param  (Closure(): void)|null  $beforeDrawing
     * @return array<string, mixed>
     */
    public function crop(Workspace $workspace, string $sourceId, int $page, ?array $header, ?array $footer, bool $remove = true, ?Closure $beforeDrawing = null): array
    {
        $this->assertAvailable();
        $source = $this->source($workspace, $sourceId);
        $this->assertPage($source, $page);

        $bands = ['header' => self::band($header), 'footer' => self::band($footer)];
        foreach (['header' => $header, 'footer' => $footer] as $kind => $sent) {
            if ($sent !== null && $bands[$kind] === null) {
                throw ValidationException::withMessages([$kind => trans('studio.template.import.band_invalid')]);
            }
        }
        if ($bands['header'] === null && $bands['footer'] === null) {
            throw ValidationException::withMessages(['header' => trans('studio.template.import.no_band')]);
        }

        if ($beforeDrawing !== null) {
            $beforeDrawing();
        }
        try {
            // The source's own page number, form code and title would be wrong on every new
            // form: taken out, unless asked not to; a library form's number and title are known.
            $cut = $this->engine->cropBands($this->engineFile($source), $page, $bands['header'], $bands['footer'], $remove, $source['form_code'] ?? null, $source['title'] ?? null);
        } catch (DocsEngineException $exception) {
            throw $this->refusal($exception, $page);
        }

        $answer = ['name' => $source['name'], 'keep_numbers' => ! $remove, 'remove' => $remove];
        // What was asked and what came back, never the file: enough to say why nothing was taken out.
        Log::info('Studio template import crop', [
            'source_id' => $source['id'],
            'source' => $source['kind'],
            'format' => $source['format'],
            'sha256' => $source['sha256'] ?? null,
            'size' => $source['size'] ?? null,
            'page' => $page,
            'header' => $bands['header'],
            'footer' => $bands['footer'],
            'remove' => $remove,
            'form_code' => $source['form_code'] ?? null,
            'title_sent' => isset($source['title']),
            'removed' => array_map(static fn ($item) => ($item['band'] ?? '?') . ':' . ($item['kind'] ?? '?'), array_filter((array) ($cut['removed'] ?? []), 'is_array')),
            'warnings' => array_values(array_filter((array) ($cut['warnings'] ?? []), 'is_string')),
        ]);
        // What the engine took out, each item naming its band (or listed under it).
        $removed = array_values(array_filter((array) ($cut['removed'] ?? []), 'is_array'));
        $warnings = array_values(array_filter((array) ($cut['warnings'] ?? []), 'is_string'));
        $answer['warnings'] = $warnings;
        foreach ($bands as $kind => $band) {
            if ($band === null) {
                $answer[$kind] = null;

                continue;
            }
            $png = base64_decode((string) ($cut[$kind]['png_b64'] ?? ''), true);
            if (! is_string($png) || ! str_starts_with($png, "\x89PNG")) {
                Log::warning('Studio template import: no cut picture', ['source_id' => $source['id'], 'kind' => $kind]);

                throw new HttpException(503, trans('studio.template.import.busy'));
            }
            $id = (string) Str::uuid();
            $path = StudioTemplates::assetFile($workspace->id, $id, 'png');
            $this->storage->put($path, $png);
            $answer[$kind] = [
                'asset_id' => $id,
                'url' => $this->storage->temporaryUrl($path, null, 60)['url'],
                'width' => (int) ($cut[$kind]['width'] ?? 0),
                'height' => (int) ($cut[$kind]['height'] ?? 0),
                // Nothing on the band, or nothing left once the numbers are out: worth not using.
                'blank' => in_array("band_blank: {$kind}", $warnings, true),
                // What the engine took out of the picture (the source's page number, its form code).
                'removed' => array_values(array_map(
                    static fn (array $item) => self::removedItem($item, $band),
                    [
                        ...array_filter((array) ($cut[$kind]['removed'] ?? []), 'is_array'),
                        ...array_filter($removed, static fn (array $item) => ($item['band'] ?? null) === $kind),
                    ],
                )),
            ];
        }

        return $answer;
    }

    /**
     * A band as kept and sent: `{y0, y1}`, fractions of the page's height
     * from its top, inside the page and at least 2% of it; null otherwise.
     *
     * @return array{y0: float, y1: float, confidence?: float}|null
     */
    public static function band(mixed $band, bool $withConfidence = false): ?array
    {
        if (! is_array($band) || ! is_numeric($band['y0'] ?? null) || ! is_numeric($band['y1'] ?? null)) {
            return null;
        }
        [$y0, $y1] = [(float) $band['y0'], (float) $band['y1']];
        if ($y0 < 0 || $y1 > 1.0001) {
            return null;
        }
        // The values sent, judged as the engine judges them: at least 2% of the
        // page, as plain floats (0.12 - 0.10 is a hair under 0.02, and refused).
        $kept = ['y0' => round($y0, 4), 'y1' => round(min(1.0, $y1), 4)];
        if ($kept['y1'] - $kept['y0'] < 0.02) {
            return null;
        }
        if ($withConfidence) {
            $kept['confidence'] = round(max(0.0, min(1.0, (float) ($band['confidence'] ?? 0))), 2);
        }

        return $kept;
    }

    /**
     * What a crop would take out of the page, as the engine names it: its
     * kind, its words, and where it is as fractions of the page from its
     * top-left (`page_box`).
     *
     * @return list<array{kind: string, text: ?string, page_box: array{x: float, y: float, w: float, h: float}}>
     */
    private static function candidates(mixed $candidates): array
    {
        $kept = [];
        foreach (is_array($candidates) ? $candidates : [] as $item) {
            $box = is_array($item) ? ($item['page_box'] ?? $item['box'] ?? null) : null;
            if (! is_array($box) || ! isset($box['x'], $box['y'], $box['w'], $box['h']) || ! is_string($item['kind'] ?? null)) {
                continue;
            }
            $kept[] = [
                'kind' => $item['kind'],
                'text' => is_string($item['text'] ?? null) ? $item['text'] : null,
                'page_box' => array_map(static fn ($value) => round(max(0.0, min(1.0, (float) $value)), 4), ['x' => $box['x'], 'y' => $box['y'], 'w' => $box['w'], 'h' => $box['h']]),
            ];
        }

        return $kept;
    }

    /**
     * One thing the engine took out of a band: its kind, its words, and where
     * it was, as fractions of the band's picture (`box`) and of the page
     * (`page_box`, as the engine gives it).
     *
     * @param  array<string, mixed>  $item
     * @param  array{y0: float, y1: float}  $band
     * @return array<string, mixed>
     */
    private static function removedItem(array $item, array $band): array
    {
        $page = is_array($item['box'] ?? null) && isset($item['box']['x'], $item['box']['y'], $item['box']['w'], $item['box']['h']) ? $item['box'] : null;
        $height = max(0.0001, $band['y1'] - $band['y0']);
        $fraction = static fn (float $value) => round(max(0.0, min(1.0, $value)), 4);

        return [
            'kind' => (string) ($item['kind'] ?? ''),
            'text' => is_string($item['text'] ?? null) ? $item['text'] : null,
            'box' => $page === null ? null : [
                'x' => $fraction((float) $page['x']),
                'y' => $fraction(((float) $page['y'] - $band['y0']) / $height),
                'w' => $fraction((float) $page['w']),
                'h' => $fraction((float) $page['h'] / $height),
            ],
            'page_box' => $page === null ? null : array_map('floatval', array_intersect_key($page, array_flip(['x', 'y', 'w', 'h']))),
        ];
    }

    /** Not offered on an engine that cannot read a file's header: soon, never an error of the person's. */
    private function assertAvailable(): void
    {
        if (! $this->engine->drawsTemplateImages()) {
            throw new HttpException(503, trans('studio.template.import.soon'));
        }
    }

    /** @param  array<string, mixed>  $source */
    private function assertPage(array $source, int $page): void
    {
        if ($page < 1 || (isset($source['page_count']) && $page > (int) $source['page_count'])) {
            throw ValidationException::withMessages(['page' => trans('studio.template.import.page_not_found')]);
        }
    }

    /**
     * A file uploaded for its header: a PDF, a Word file or a picture, read
     * by its bytes, kept privately.
     *
     * @return array<string, mixed>
     */
    private function fromFile(Workspace $workspace, User $user, UploadedFile $file): array
    {
        $local = (string) $file->getRealPath();
        $head = (string) @file_get_contents($local, false, null, 0, 8);
        $format = match (true) {
            str_starts_with($head, "\x89PNG\r\n\x1A\n") => 'png',
            str_starts_with($head, "\xFF\xD8\xFF") => 'jpg',
            default => StudioUploader::detectFormat($local),
        };
        if (! in_array($format, self::FORMATS, true)) {
            throw ValidationException::withMessages(['file' => trans('studio.template.import.unsupported')]);
        }

        $id = (string) Str::uuid();
        $path = $this->storage->templateImportPath($workspace->id, $id, 'source.' . $format);
        $bytes = (string) file_get_contents($local);
        $this->storage->put($path, $bytes);
        $name = trim(Str::limit((string) $file->getClientOriginalName(), 200, ''));

        return $this->keep($workspace, [
            'id' => $id,
            'kind' => 'file',
            'name' => $name !== '' ? $name : trans('studio.template.import.file_name', [], 'he'),
            'format' => $format,
            'path' => $path,
            'sha256' => hash('sha256', $bytes),
            'size' => strlen($bytes),
            'created_by' => $user->id,
            'created_at' => now()->toIso8601String(),
        ]);
    }

    /**
     * A form in the workspace's library, as it is now: its current version,
     * read where it is kept.
     *
     * @return array<string, mixed>
     */
    private function fromDocument(Workspace $workspace, User $user, string $documentId): array
    {
        $document = Str::isUuid($documentId)
            ? StudioDocument::forWorkspace($workspace->id)->whereKey($documentId)->with('currentVersion')->first()
            : null;
        $version = $document?->currentVersion;
        if ($document === null || $version === null || ! $this->storage->exists($version->storage_path)) {
            throw new HttpException(404, trans('studio.document.not_found'));
        }

        $code = trim((string) $document->form_code);
        $title = trim((string) $document->title) !== '' ? trim((string) $document->title) : (string) $document->original_filename;
        $name = $code !== '' && ! str_contains($title, $code)
            ? trans('studio.template.import.document_name', ['code' => $code, 'title' => $title], 'he')
            : $title;

        return $this->keep($workspace, [
            'id' => (string) Str::uuid(),
            'kind' => 'document',
            'name' => Str::limit($name, 200, ''),
            'format' => (string) $version->format,
            'path' => (string) $version->storage_path,
            'sha256' => $version->sha256,
            'size' => $version->size,
            'document_id' => $document->id,
            'version_id' => $version->id,
            'form_code' => $code !== '' ? $code : null,
            // Its title as the library knows it (never a file name): taken out of a band that prints it.
            'title' => trim((string) $document->title) !== '' ? Str::limit(trim((string) $document->title), 200, '') : null,
            'created_by' => $user->id,
            'created_at' => now()->toIso8601String(),
        ]);
    }

    /**
     * A file read before, by its id, in this workspace only.
     *
     * @return array<string, mixed>
     */
    private function source(Workspace $workspace, string $sourceId): array
    {
        $manifest = Str::isUuid($sourceId) ? $this->storage->templateImportPath($workspace->id, $sourceId, self::MANIFEST) : null;
        $source = $manifest !== null && $this->storage->exists($manifest) ? json_decode($this->storage->get($manifest), true) : null;
        if (! is_array($source) || ($source['id'] ?? null) !== $sourceId || ! $this->storage->exists($source['path'] ?? null)) {
            throw new HttpException(404, trans('studio.template.import.source_not_found'));
        }

        return $source;
    }

    /**
     * @param  array<string, mixed>  $source
     * @return array<string, mixed>
     */
    private function keep(Workspace $workspace, array $source): array
    {
        $this->storage->put($this->storage->templateImportPath($workspace->id, $source['id'], self::MANIFEST), (string) json_encode($source, JSON_UNESCAPED_UNICODE));

        return $source;
    }

    /** @param  array<string, mixed>  $source */
    private function engineFile(array $source): EngineFile
    {
        return EngineFile::fromPath((string) $source['path'], 'source.' . $source['format']);
    }

    /**
     * @param  array<string, mixed>  $source
     * @param  array<string, mixed>  $read
     * @return array<string, mixed>
     */
    private function answer(Workspace $workspace, array $source, array $read): array
    {
        $format = (string) ($read['format'] ?? $source['format']);

        return [
            'source_id' => $source['id'],
            'name' => $source['name'],
            'kind' => match ($format) {
                'png', 'jpg' => 'image',
                'docx', 'doc' => 'word',
                default => 'pdf',
            },
            'format' => $format,
            'page' => (int) $read['page'],
            'page_count' => (int) $read['page_count'],
            'page_url' => $this->storage->temporaryUrl($this->storage->templateImportPath($workspace->id, $source['id'], "page-{$read['page']}.png"), null, 60)['url'],
            'width' => (int) $read['width'],
            'height' => (int) $read['height'],
            'page_size_pt' => $read['page_size_pt'],
            'header' => $read['header'],
            'footer' => $read['footer'],
            'removal_candidates' => (array) ($read['removal_candidates'] ?? []),
            'banner' => (bool) ($read['banner'] ?? false),
            'images_available' => $this->engine->drawsTemplateImages(),
        ];
    }

    /** What the engine could not do with a file, said the way the person can act on it. */
    private function refusal(DocsEngineException $exception, int $page): HttpException|DocsEngineException
    {
        // Studio is waking: the browser is told so (studio_starting) and asks again.
        if ($exception->isStarting()) {
            return $exception;
        }

        Log::info('Studio template import refused', ['code' => $exception->errorCode, 'status' => $exception->status, 'error' => $exception->getMessage()]);

        return match (true) {
            $exception->errorCode === 'encrypted' => new HttpException(422, trans('studio.template.import.encrypted')),
            $exception->errorCode === 'input_too_large' => new HttpException(422, trans('studio.template.import.too_large')),
            $exception->errorCode === 'bad_request' && $page > 1 => new HttpException(422, trans('studio.template.import.page_not_found')),
            $exception->isTransient() || in_array($exception->errorCode, ['not_configured', 'invalid_response', 'not_found'], true) => new HttpException(503, trans('studio.template.import.busy')),
            default => new HttpException(422, trans('studio.template.import.unreadable')),
        };
    }
}
