<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioTemplate;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Reads a Word template for the template editor: a DOC is made a DOCX
 * first; the engine then draws its pages and finds the parts on them
 * (header, footer, declaration, signatures, fixed text) and where a new
 * form's content would best go. An engine without the analysis still draws
 * the pages, and the template is ready with the engine's own placement (the
 * body, between the template's header and footer).
 *
 * Every page image goes in a folder of its own analysis, and an analysis
 * lands only while the file it read is still the template's, so a file
 * replaced meanwhile is never shown with the pages of the one before.
 */
class StudioTemplateAnalyzer
{
    /** Pages of a template kept as images; a letterhead has one or two. */
    public const MAX_PAGES = 6;

    private const RENDER_DPI = 80;

    /** The resolution of the analysis's own page images (engine 0.5.3.2). */
    private const ANALYSIS_DPI = 110;

    /**
     * The parts a template is shown with, and what each is called: the
     * engine's roles (a marker for the content, `[[...]]`, is a placeholder).
     */
    public const PART_KINDS = ['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'placeholder', 'title', 'empty'];

    /** A template as the engine reads it: a letterhead to write a form into, or a form of its own. */
    public const DOCUMENT_KINDS = ['letterhead', 'full_form'];

    /** A run of the body the engine keeps whole. */
    public const GROUP_KINDS = ['list', 'checklist'];

    public function __construct(
        private DocsEngineClient $engine,
        private StudioStorage $storage,
    ) {
    }

    public function analyze(StudioTemplate $template, string $sourcePath): void
    {
        if ($template->source_path !== $sourcePath) {
            return;
        }

        $folder = dirname($sourcePath);

        try {
            $docxPath = $this->docx($template, $sourcePath, $folder);
            $file = EngineFile::fromPath($docxPath, 'template.docx');

            try {
                $analysis = $this->fromAnalysis($this->engine->analyzeTemplate($file), $folder);
            } catch (DocsEngineException $exception) {
                if (! in_array($exception->status, [404, 405], true)) {
                    throw $exception;
                }
                // An engine that does not analyse templates yet: the pages alone.
                $analysis = $this->fromRendering($file, $folder);
            }
        } catch (DocsEngineException $exception) {
            Log::warning('Studio template analysis failed', ['template_id' => $template->id, 'code' => $exception->errorCode, 'error' => $exception->getMessage()]);
            $this->fail($template, $sourcePath, $exception->isTransient() ? trans('studio.template.analyze_unavailable', [], 'he') : trans('studio.template.analyze_failed', [], 'he'));

            return;
        } catch (Throwable $exception) {
            Log::error('Studio template analysis failed', ['template_id' => $template->id, 'error' => $exception->getMessage()]);
            $this->fail($template, $sourcePath, trans('studio.template.analyze_failed', [], 'he'));

            return;
        }

        DB::transaction(function () use ($template, $sourcePath, $docxPath, $analysis) {
            $locked = StudioTemplate::query()->lockForUpdate()->find($template->id);
            if ($locked === null || $locked->source_path !== $sourcePath) {
                return;
            }

            $locked->forceFill([
                'status' => StudioTemplate::STATUS_READY,
                'base_docx_path' => $docxPath,
                'analysis' => $analysis,
                'content_region' => null,
                'error' => null,
                'thumbnail_path' => $analysis['pages'][0]['path'] ?? null,
            ])->save();
        });
    }

    /** The analysis gave up on this file: a Hebrew reason, the template kept. */
    public function fail(StudioTemplate $template, string $sourcePath, string $message): void
    {
        DB::transaction(function () use ($template, $sourcePath, $message) {
            $locked = StudioTemplate::query()->lockForUpdate()->find($template->id);
            if ($locked === null || $locked->source_path !== $sourcePath) {
                return;
            }

            $locked->forceFill(['status' => StudioTemplate::STATUS_FAILED, 'error' => Str::limit($message, 990, '')])->save();
        });
    }

    /**
     * The DOCX the engine prints on: the file itself, or a DOC converted.
     */
    private function docx(StudioTemplate $template, string $sourcePath, string $folder): string
    {
        if ($template->source_format !== StudioDocument::FORMAT_DOC) {
            return $sourcePath;
        }

        $answer = $this->engine->convert(EngineFile::fromPath($sourcePath, 'template.doc'), StudioDocument::FORMAT_DOCX, false, 120);
        $docx = base64_decode((string) ($answer['output_b64'] ?? ''), true);
        if (! is_string($docx) || ! str_starts_with($docx, "PK\x03\x04")) {
            throw DocsEngineException::invalidResponse('convert', 'no DOCX in the answer');
        }

        $path = $folder . '/template.docx';
        $this->storage->put($path, $docx);

        return $path;
    }

    /**
     * @param  array<string, mixed>  $answer  `/v1/template/analyze`
     * @return array<string, mixed>
     */
    private function fromAnalysis(array $answer, string $folder): array
    {
        // Every page in the template's own size when the engine gives it, else from the images.
        $geometry = is_array($answer['page'] ?? null) && is_numeric($answer['page']['width_pt'] ?? null) && is_numeric($answer['page']['height_pt'] ?? null)
            ? ['width' => (float) $answer['page']['width_pt'], 'height' => (float) $answer['page']['height_pt']]
            : null;
        $pages = $this->pages((array) ($answer['pages'] ?? []), $folder, is_numeric($answer['dpi'] ?? null) ? (float) $answer['dpi'] : self::ANALYSIS_DPI, $geometry);
        if ($pages === []) {
            throw DocsEngineException::invalidResponse('template_analyze', 'no page images in the answer');
        }
        $sizes = array_column($pages, null, 'page');

        $parts = [];
        foreach (array_slice((array) ($answer['parts'] ?? []), 0, 40) as $index => $part) {
            if (! is_array($part)) {
                continue;
            }
            $page = (int) ($part['page'] ?? 1);
            $box = isset($sizes[$page]) ? self::box($part['box'] ?? $part['bbox'] ?? null, $sizes[$page]['width'], $sizes[$page]['height']) : null;
            if ($box === null) {
                continue;
            }
            $kind = in_array($part['kind'] ?? null, self::PART_KINDS, true) ? $part['kind'] : 'fixed_text';
            $id = is_string($part['id'] ?? null) && preg_match('/^[\w.:-]{1,64}$/', $part['id']) === 1 ? $part['id'] : 'part-' . ($index + 1);
            $parts[] = ['id' => $id, 'kind' => $kind, 'page' => $page, 'box' => $box]
                // An emblem, a logo or the organisation's lines at the top of the body (0.5.3.9): the
                // letterhead's, though not in the Word file's header.
                + (($part['letterhead'] ?? false) === true ? ['letterhead' => true] : [])
                // Its first words, to tell a line the template repeats on every page (0.5.3.6).
                + (is_string($part['excerpt'] ?? null) && trim($part['excerpt']) !== '' ? ['excerpt' => Str::limit(StudioTextAnalyzer::canonical($part['excerpt']), 80, '')] : [])
                // What the block is (a paragraph, a table), and the whole list or checklist it is
                // one line of: a form's content never goes inside one (0.5.3.6).
                + (is_string($part['block_kind'] ?? null) ? ['block_kind' => Str::limit($part['block_kind'], 20, '')] : [])
                + (is_string($part['group'] ?? null) && preg_match('/^[\w.:-]{1,40}$/', $part['group']) === 1
                    ? ['group' => $part['group'], 'group_kind' => in_array($part['group_kind'] ?? null, self::GROUP_KINDS, true) ? $part['group_kind'] : 'list']
                    : []);
        }

        $suggested = null;
        $region = $answer['suggested_region'] ?? null;
        if (is_array($region)) {
            $page = max(1, (int) ($region['page'] ?? 1));
            // A first page with no room left: the next page's body, which the template does not
            // show yet, in the size of its pages.
            $newPage = ($region['new_page'] ?? false) === true;
            $size = $sizes[$page] ?? ($newPage && $sizes !== [] ? $sizes[max(array_keys($sizes))] : null);
            $box = $size === null ? null : self::box($region['box'] ?? $region['bbox'] ?? null, $size['width'], $size['height']);
            $suggested = $box === null ? null : ['page' => $page, 'box' => $box] + ($newPage ? ['new_page' => true] : []);
        }

        // The first page between its header and its footer, as the engine drew it.
        $bodyArea = null;
        $area = $answer['body_area'] ?? null;
        if (is_array($area) && isset($sizes[(int) ($area['page'] ?? 1)])) {
            $page = (int) ($area['page'] ?? 1);
            $box = self::box($area['box'] ?? null, $sizes[$page]['width'], $sizes[$page]['height']);
            $bodyArea = $box === null ? null : ['page' => $page, 'box' => $box];
        }

        return [
            'mode' => 'analyzed',
            'engine_version' => is_string($answer['engine_version'] ?? null) ? $answer['engine_version'] : null,
            'page_count' => max(count($pages), (int) ($answer['page_count'] ?? 0)),
            'page_size' => is_string($answer['page_size'] ?? null) ? Str::limit($answer['page_size'], 16, '') : null,
            'pages' => $pages,
            'parts' => $parts,
            // A letterhead or a full form, as the engine reads the rendered page (0.5.3.6).
            'document_kind' => in_array($answer['document_kind'] ?? null, self::DOCUMENT_KINDS, true) ? $answer['document_kind'] : null,
            'body_area' => $bodyArea,
            'suggested_region' => $suggested,
            // Where the engine can put a form's content ("b3:before", "end"): a
            // region chosen is sent as the nearest of them.
            'insert_points' => self::insertPoints((array) ($answer['insert_points'] ?? []), $sizes),
            'suggested_insert_at' => is_string($answer['suggested_insert_at'] ?? null) ? Str::limit($answer['suggested_insert_at'], 40, '') : null,
            // The template's own declaration and signature block: a form in it brings neither.
            'has_declaration' => (bool) ($answer['has_declaration'] ?? false),
            'has_signatures' => (bool) ($answer['has_signatures'] ?? false),
            'warnings' => array_values(array_slice(array_filter((array) ($answer['warnings'] ?? []), 'is_string'), 0, 20)),
        ];
    }

    /**
     * The pages alone, drawn by the engine, for an engine without the
     * analysis.
     *
     * @return array<string, mixed>
     */
    private function fromRendering(EngineFile $file, string $folder): array
    {
        $first = $this->engine->render($file, [1], self::RENDER_DPI);
        $count = max(1, (int) ($first['page_count'] ?? 1));
        $drawn = (array) ($first['pages'] ?? []);
        if ($count > 1) {
            $rest = $this->engine->render($file, range(2, min($count, self::MAX_PAGES)), self::RENDER_DPI);
            $drawn = array_merge($drawn, (array) ($rest['pages'] ?? []));
        }

        $pages = $this->pages($drawn, $folder, self::RENDER_DPI);
        if ($pages === []) {
            throw DocsEngineException::invalidResponse('render', 'no page images in the answer');
        }

        return [
            'mode' => 'pages',
            'engine_version' => is_string($first['engine_version'] ?? null) ? $first['engine_version'] : null,
            'page_count' => $count,
            'page_size' => null,
            'pages' => $pages,
            'parts' => [],
            'suggested_region' => null,
            'insert_points' => [],
            'warnings' => [],
        ];
    }

    /**
     * @param  array<int, mixed>  $points
     * @param  array<int, array{width: float, height: float}>  $sizes  page => size
     * @return list<array{id: string, kind: ?string, page: ?int, box: ?array, label_he: ?string}>
     */
    private static function insertPoints(array $points, array $sizes): array
    {
        $out = [];
        foreach (array_slice($points, 0, 200) as $point) {
            if (! is_array($point) || ! is_string($point['id'] ?? null) || preg_match('/^[\w.:-]{1,40}$/', $point['id']) !== 1) {
                continue;
            }
            $page = is_numeric($point['page'] ?? null) ? (int) $point['page'] : null;
            $out[] = [
                'id' => $point['id'],
                'kind' => is_string($point['kind'] ?? null) ? Str::limit($point['kind'], 20, '') : null,
                'page' => $page,
                'box' => $page !== null && isset($sizes[$page]) ? self::box($point['box'] ?? null, $sizes[$page]['width'], $sizes[$page]['height']) : null,
                'label_he' => is_string($point['label_he'] ?? null) ? Str::limit($point['label_he'], 120, '') : null,
            ];
        }

        return $out;
    }

    /**
     * Page images stored with this analysis, and each page's size in PDF
     * points (the template's, else the engine's per page, else from the
     * image at its resolution).
     *
     * @param  array<int, mixed>  $answerPages
     * @param  array{width: float, height: float}|null  $geometry
     * @return list<array{page: int, path: string, width: float, height: float}>
     */
    private function pages(array $answerPages, string $folder, ?float $dpi, ?array $geometry = null): array
    {
        $pages = [];
        foreach (array_slice($answerPages, 0, self::MAX_PAGES) as $index => $page) {
            $png = is_array($page) ? base64_decode((string) ($page['png_b64'] ?? ''), true) : false;
            if (! is_string($png) || ! str_starts_with($png, "\x89PNG")) {
                continue;
            }
            $number = max(1, (int) ($page['page'] ?? $index + 1));
            $scale = 72 / ($dpi ?? self::RENDER_DPI);
            $width = $geometry['width'] ?? (is_numeric($page['width_pt'] ?? null) ? (float) $page['width_pt'] : (float) ($page['width'] ?? 0) * $scale);
            $height = $geometry['height'] ?? (is_numeric($page['height_pt'] ?? null) ? (float) $page['height_pt'] : (float) ($page['height'] ?? 0) * $scale);
            $path = $folder . '/page-' . $number . '.png';
            $this->storage->put($path, $png);
            $pages[] = [
                'page' => $number,
                'path' => $path,
                'width' => round($width > 0 ? $width : 595.0, 1),
                'height' => round($height > 0 ? $height : 842.0, 1),
            ];
        }

        return $pages;
    }

    /**
     * What the template card says about the file, in Hebrew, from the
     * analysis's warnings it knows ("static_page_count: עמוד 1 מתוך 4": a
     * page count typed as text, which a new form will not update).
     *
     * @param  list<mixed>  $warnings
     * @return list<string>
     */
    public static function notes(array $warnings): array
    {
        $notes = [];
        foreach ($warnings as $warning) {
            // A page count typed on every page is said once, by its first.
            if (is_string($warning) && preg_match('/^static_page_count:\s*(?<text>.+)$/u', $warning, $match) === 1) {
                $notes[] = StudioHebrew::trans('studio.template.notes.static_page_count', ['text' => \Illuminate\Support\Str::limit(trim($match['text']), 60, '…')]);
                break;
            }
        }

        return array_values(array_unique($notes));
    }

    /**
     * A box as the editor draws it: fractions of the page from its top-left
     * corner. Takes `{x, y, w, h}` or `[x0, y0, x1, y1]`, as fractions or in
     * PDF points.
     *
     * @return array{x: float, y: float, w: float, h: float}|null
     */
    public static function box(mixed $box, float $pageWidth, float $pageHeight): ?array
    {
        if (! is_array($box)) {
            return null;
        }

        if (array_is_list($box) && count($box) === 4) {
            [$x0, $y0, $x1, $y1] = array_map(static fn ($value) => is_numeric($value) ? (float) $value : NAN, $box);
            $box = ['x' => $x0, 'y' => $y0, 'w' => $x1 - $x0, 'h' => $y1 - $y0];
        }

        $values = [];
        foreach (['x', 'y', 'w', 'h'] as $key) {
            if (! is_numeric($box[$key] ?? null)) {
                return null;
            }
            $values[$key] = (float) $box[$key];
        }

        if (max($values) > 1.0001 && $pageWidth > 0 && $pageHeight > 0) {
            $values = [
                'x' => $values['x'] / $pageWidth,
                'y' => $values['y'] / $pageHeight,
                'w' => $values['w'] / $pageWidth,
                'h' => $values['h'] / $pageHeight,
            ];
        }

        $x = min(1.0, max(0.0, $values['x']));
        $y = min(1.0, max(0.0, $values['y']));
        $w = min(1.0 - $x, max(0.0, $values['w']));
        $h = min(1.0 - $y, max(0.0, $values['h']));

        if ($w < 0.005 || $h < 0.005) {
            return null;
        }

        return ['x' => round($x, 4), 'y' => round($y, 4), 'w' => round($w, 4), 'h' => round($h, 4)];
    }
}
