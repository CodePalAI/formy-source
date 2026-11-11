<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Turns the engine's `/v1/inspect` answer into what the library stores.
 *
 * The engine is the authority on a file — format, pages, producer, tags,
 * logo, logical-order text — and anything it leaves out is read from that
 * text here, so a missing key degrades a KPI to "computed" rather than to
 * "blank". Inspection results are kept per version (`meta`) and copied onto
 * the document whenever that version is the current one.
 */
class StudioInspector
{
    public function __construct(
        private DocsEngineClient $engine,
        private StudioStorage $storage,
        private StudioTextAnalyzer $text,
    ) {
    }

    /**
     * Inspect one version and record the result. Throws
     * {@see \App\Service\Studio\Engine\DocsEngineException} when the engine
     * cannot read the file; the caller decides what that means.
     */
    public function inspect(StudioDocumentVersion $version): StudioDocumentVersion
    {
        $document = $version->document;
        $response = $this->engine->inspect(EngineFile::fromVersion($version, $document?->original_filename
            ? StudioStorage::safeFilename($document->original_filename, $version->format)
            : null));

        $meta = $this->normalize($response, (string) $version->format);
        $updates = [];

        if (! $version->isInspected()) {
            $updates['meta'] = $meta;
        }
        if ($version->page_count === null && $meta['page_count'] !== null) {
            $updates['page_count'] = $meta['page_count'];
        }
        if ($version->text_excerpt === null) {
            $updates['text_excerpt'] = $this->excerpt($response['text'] ?? $response['text_excerpt'] ?? null);
        }
        if ($version->thumbnail_path === null && $document !== null && ($thumbnail = $this->decodeImage($response['thumbnail_b64'] ?? null)) !== null) {
            $path = $this->storage->thumbnailPath($document, (int) $version->number);
            $this->storage->put($path, $thumbnail);
            $updates['thumbnail_path'] = $path;
        }

        if ($updates !== []) {
            $version->forceFill($updates)->save();
        }

        if ($document !== null && $document->current_version_id === $version->id) {
            $this->syncDocument($document, $version);
            $this->pair($document);
        }

        return $version;
    }

    /**
     * Copy a version's inspection onto its document. Called when inspection
     * finishes for the current version and whenever the current pointer moves.
     */
    public function syncDocument(StudioDocument $document, StudioDocumentVersion $version): void
    {
        $meta = $version->meta;

        if (! is_array($meta)) {
            // Not inspected yet: the document keeps its previous answers until
            // the inspection queued for this version lands.
            $document->forceFill(['inspection_status' => StudioDocument::INSPECTION_PENDING])->save();

            return;
        }

        $health = (array) ($meta['health'] ?? []);
        $updates = [
            'format' => $version->format,
            // Read again from the text with today's rule: a version inspected
            // before it would otherwise bring the old answer back on rollback.
            'language' => $this->text->language((string) $version->text_excerpt) ?? $meta['language'] ?? $document->language,
            'form_code' => $meta['form_code'] ?? $document->form_code,
            'version_label' => $meta['version_label'] ?? $document->version_label,
            'page_count' => $meta['page_count'] ?? $version->page_count,
            'page_size' => $meta['page_size'] ?? $document->page_size,
            'producer' => $meta['producer'] ?? $document->producer,
            'tagged' => $meta['tagged'] ?? null,
            'health' => $health,
            'old_name_count' => (int) data_get($health, 'old_name.total', 0),
            'has_old_logo' => (bool) ($health['old_logo'] ?? false),
            'has_fax' => (int) ($health['fax'] ?? 0) > 0,
            'has_whatsapp' => (int) ($health['whatsapp'] ?? 0) > 0,
            'outdated_year' => (bool) ($health['outdated_year'] ?? false),
            'inspection_status' => StudioDocument::INSPECTION_READY,
            'inspection_error' => null,
        ];

        // The title is the user's once they (or an earlier inspection) set it;
        // only the filename placeholder is replaced by the engine's guess.
        $guess = trim((string) ($meta['title_guess'] ?? ''));
        if ($guess !== '' && $document->title === self::defaultTitle($document->original_filename)) {
            $updates['title'] = Str::limit($guess, 490, '');
        }

        $document->forceFill($updates)->save();
    }

    public function markFailed(StudioDocument $document, string $message): void
    {
        $document->forceFill([
            'inspection_status' => StudioDocument::INSPECTION_FAILED,
            'inspection_error' => Str::limit($message, 990, ''),
        ])->save();
    }

    public static function defaultTitle(string $originalFilename): string
    {
        $title = trim((string) pathinfo($originalFilename, PATHINFO_FILENAME));

        return Str::limit($title === '' ? $originalFilename : $title, 490, '');
    }

    /**
     * Link a PDF with its Word source (or the other way round) by form code,
     * when each side has exactly one unpaired candidate.
     */
    public function pair(StudioDocument $document): void
    {
        if ($document->paired_document_id !== null || $document->form_code === null) {
            return;
        }

        $wantWord = $document->format === StudioDocument::FORMAT_PDF;
        $candidates = StudioDocument::query()
            ->where('workspace_id', $document->workspace_id)
            ->where('form_code', $document->form_code)
            ->whereKeyNot($document->id)
            ->whereNull('paired_document_id')
            ->whereIn('format', $wantWord ? [StudioDocument::FORMAT_DOCX, StudioDocument::FORMAT_DOC] : [StudioDocument::FORMAT_PDF])
            ->limit(2)
            ->get();

        if ($candidates->count() !== 1) {
            return;
        }

        $other = $candidates->first();

        DB::transaction(function () use ($document, $other) {
            $document->forceFill(['paired_document_id' => $other->id])->save();
            $other->forceFill(['paired_document_id' => $document->id])->save();
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function normalize(array $engine, string $format): array
    {
        $text = (string) ($engine['text'] ?? $engine['text_excerpt'] ?? '');
        $fromText = $this->text->health($text);
        $engineHealth = is_array($engine['health'] ?? null) ? $engine['health'] : [];

        $versionLabel = $this->string($engine['version_label'] ?? null) ?? $this->text->versionLabel($text);
        $tagged = isset($engine['tagged']) ? (bool) $engine['tagged'] : null;

        $health = [
            'old_name' => $this->oldName($engineHealth, $fromText),
            'old_logo' => (bool) ($engineHealth['old_logo'] ?? false),
            'new_logo' => (bool) ($engineHealth['new_logo'] ?? false),
            'new_name' => $this->count($engineHealth['new_name'] ?? 0),
            'bare_name' => $this->count($engineHealth['bare_name'] ?? 0),
            'scanned_pages' => $this->count($engineHealth['scanned_pages'] ?? 0),
            'fax' => $this->count($engineHealth['fax'] ?? $engineHealth['mentions_fax'] ?? $fromText['fax']),
            'whatsapp' => $this->count($engineHealth['whatsapp'] ?? $engineHealth['mentions_whatsapp'] ?? $fromText['whatsapp']),
            'untagged' => $format === StudioDocument::FORMAT_PDF && $tagged === false,
            'has_gender_note' => (bool) ($engineHealth['has_gender_note'] ?? $engineHealth['gender_note'] ?? $fromText['has_gender_note']),
            'cross_line_hits' => $this->count($engineHealth['cross_line_hits'] ?? $fromText['cross_line_hits']),
            'arabic_old_name' => $this->count($engineHealth['arabic_old_name'] ?? $fromText['arabic_old_name']),
            'latest_year' => $this->int($engineHealth['version_year'] ?? $engineHealth['latest_year'] ?? null) ?? $fromText['latest_year'],
        ];
        $health['outdated_year'] = array_key_exists('outdated_year', $engineHealth)
            ? (bool) $engineHealth['outdated_year']
            : $this->isOutdated(StudioTextAnalyzer::yearOf($versionLabel) ?? $health['latest_year']);

        return [
            'engine_version' => $this->string($engine['engine_version'] ?? null),
            'format' => $this->string($engine['format'] ?? null) ?? $format,
            'page_count' => $this->int($engine['page_count'] ?? null),
            'page_size' => $this->pageSizeName($engine['page_size'] ?? null) ?? $this->pageSize($engine['page_sizes'] ?? null),
            'producer' => $this->string($engine['producer'] ?? $engine['creator'] ?? null, 255),
            'tagged' => $tagged,
            'fonts' => array_values(array_slice(array_filter(array_map(
                static fn ($font) => is_array($font) ? ($font['name'] ?? null) : $font,
                (array) ($engine['fonts'] ?? []),
            ), 'is_string'), 0, 40)),
            'logos' => array_values(array_slice(array_filter((array) ($engine['logos'] ?? []), 'is_array'), 0, 10)),
            'converted_from' => $this->string($engine['converted_from'] ?? null, 8),
            // Read from the text with the studio's own rule, which counts the
            // Arabic a PDF prints as presentation forms; the engine's guess
            // only when there is too little text to read.
            'language' => $this->text->language($text) ?? $this->language($engine['language'] ?? null),
            'form_code' => $this->string($engine['form_code'] ?? null, 64) ?? $this->text->formCode($text),
            'version_label' => $versionLabel === null ? null : Str::limit($versionLabel, 60, ''),
            'title_guess' => $this->string($engine['title_guess'] ?? null, 490),
            'health' => $health,
        ];
    }

    public function excerpt(mixed $text): ?string
    {
        if (! is_string($text) || trim($text) === '') {
            return null;
        }

        return mb_substr(mb_scrub($text), 0, (int) config('studio.text_excerpt_chars', 50_000));
    }

    /**
     * @return array{total: int, variants: array<string, int>, short_refs: int}
     */
    private function oldName(array $engineHealth, array $fromText): array
    {
        $engine = $engineHealth['old_name'] ?? null;
        $engineVariants = $engineHealth['old_name_variants'] ?? null;

        if (is_array($engine)) {
            $engineVariants ??= $engine['variants'] ?? null;
            $engine = $engine['total'] ?? null;
        }

        if (! is_numeric($engine) && ! is_array($engineVariants)) {
            return $fromText['old_name'];
        }

        $variants = is_array($engineVariants)
            ? array_filter(array_map('intval', array_filter($engineVariants, 'is_numeric')), static fn (int $count) => $count > 0)
            : $fromText['old_name']['variants'];
        arsort($variants);

        return [
            'total' => is_numeric($engine) ? (int) $engine : array_sum($variants),
            'variants' => $variants,
            'short_refs' => $this->count($engineHealth['short_refs'] ?? $fromText['old_name']['short_refs']),
            'partial' => $this->count($engineHealth['old_name_partial'] ?? 0),
        ];
    }

    private function isOutdated(?int $year): bool
    {
        if ($year === null) {
            return false;
        }

        return ((int) now()->year - $year) >= (int) config('studio.health.outdated_after_years', 3);
    }

    /** The engine's own single size name: A4, Letter, Legal, other or mixed. */
    private function pageSizeName(mixed $name): ?string
    {
        if (! is_string($name) || trim($name) === '') {
            return null;
        }

        return match (strtolower(trim($name))) {
            'a4' => 'A4',
            'letter' => 'Letter',
            'legal' => 'Legal',
            'mixed' => 'mixed',
            default => 'other',
        };
    }

    private function pageSize(mixed $sizes): ?string
    {
        if (is_string($sizes)) {
            return $this->classifyPage($sizes);
        }

        if (! is_array($sizes) || $sizes === []) {
            return null;
        }

        $classes = [];
        foreach ($sizes as $key => $size) {
            $classes[] = $this->classifyPage(is_string($key) && ! is_array($size) ? $key : $size);
        }
        $classes = array_values(array_unique(array_filter($classes)));

        return match (count($classes)) {
            0 => null,
            1 => $classes[0],
            default => 'mixed',
        };
    }

    private function classifyPage(mixed $size): ?string
    {
        if (is_string($size)) {
            $lower = strtolower(trim($size));
            if (in_array($lower, ['a4', 'letter', 'legal', 'a3', 'a5'], true)) {
                return $lower === 'a4' ? 'A4' : ($lower === 'letter' ? 'Letter' : 'other');
            }
            if (preg_match('/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/', $lower, $match)) {
                $size = [(float) $match[1], (float) $match[2]];
            } else {
                return 'other';
            }
        }

        if (is_array($size) && is_string($size['name'] ?? null) && $size['name'] !== '') {
            return $this->pageSizeName($size['name']);
        }

        if (is_array($size)) {
            $width = (float) ($size['width'] ?? $size['w'] ?? $size[0] ?? 0);
            $height = (float) ($size['height'] ?? $size['h'] ?? $size[1] ?? 0);
            [$short, $long] = [min($width, $height), max($width, $height)];

            if (abs($short - 595) <= 4 && abs($long - 842) <= 4) {
                return 'A4';
            }
            if (abs($short - 612) <= 4 && abs($long - 792) <= 4) {
                return 'Letter';
            }

            return $short > 0 ? 'other' : null;
        }

        return null;
    }

    private function language(mixed $language): ?string
    {
        if (! is_string($language)) {
            return null;
        }

        $language = strtolower(trim($language));

        return in_array($language, StudioDocument::LANGUAGES, true) ? $language : ($language === '' ? null : 'other');
    }

    private function decodeImage(mixed $b64): ?string
    {
        if (! is_string($b64) || $b64 === '') {
            return null;
        }

        if (str_starts_with($b64, 'data:') && str_contains($b64, ',')) {
            $b64 = substr($b64, strpos($b64, ',') + 1);
        }

        $bytes = base64_decode($b64, true);

        return is_string($bytes) && $bytes !== '' ? $bytes : null;
    }

    private function string(mixed $value, int $limit = 1000): ?string
    {
        if (! is_string($value) && ! is_numeric($value)) {
            return null;
        }

        $value = trim((string) $value);

        return $value === '' ? null : Str::limit($value, $limit, '');
    }

    private function int(mixed $value): ?int
    {
        return is_numeric($value) ? (int) $value : null;
    }

    private function count(mixed $value): int
    {
        if (is_bool($value)) {
            return $value ? 1 : 0;
        }

        return is_numeric($value) ? max(0, (int) $value) : 0;
    }
}
