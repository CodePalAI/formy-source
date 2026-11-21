<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * A version as it goes out of the studio: in the format it was uploaded in.
 *
 * The engine edits a DOC as a DOCX, so a changed DOC is a DOCX version; it
 * goes out as a DOC again, converted by the engine and kept next to the
 * version (which itself is never rewritten), so it is converted once. When
 * the conversion fails, the DOCX goes out instead and says so - a file is
 * never left out.
 */
class StudioOriginalFormat
{
    public const CONVERTED = 'converted';
    public const FAILED = 'failed';

    /** Converted, and the engine's check of the DOC against the DOCX found a difference (engine 0.5.3.2). */
    public const FLAGGED = 'flagged';

    /** Not tried: the engine does not convert to DOC yet. */
    public const UNAVAILABLE = 'unavailable';

    /** Converted, but the DOC's content differed from the DOCX: the DOCX goes out. */
    public const KEPT_DOCX = 'kept_docx';

    /** Seconds one conversion may take. */
    public const CONVERT_TIMEOUT_SECONDS = 60;

    /** Bytes every DOC (an OLE compound file) starts with. */
    private const OLE_MAGIC = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";

    public function __construct(
        private DocsEngineClient $engine,
        private StudioStorage $storage,
    ) {
    }

    /** The format the document was uploaded in: its first version's. */
    public static function uploadedFormat(StudioDocument $document, ?StudioDocumentVersion $first = null): string
    {
        $first ??= $document->relationLoaded('versions')
            ? $document->versions->firstWhere('number', 1)
            : StudioDocumentVersion::query()->where('document_id', $document->id)->where('number', 1)->first(['id', 'format']);

        return (string) ($first?->format ?? $document->format);
    }

    /**
     * The file to hand out for this version: its own, or the DOC it was
     * uploaded as.
     *
     * The engine reads the DOC it made back and compares it with the DOCX
     * (engine 0.5.3.2). Only a difference of layout alone (`doc_render_changed`,
     * the text the same) lets the DOC go out, said to be worth a look; any
     * difference of content - words, pictures, the text, the page count - or
     * a check that could not run keeps the DOCX, and says why. Each answer is
     * kept beside the version, so a document is converted once.
     *
     * @param  int|null  $timeout  seconds a conversion may take; 0 means there is no time left to convert
     * @return array{path: string, format: string, conversion: ?string, flagged: bool}
     */
    public function file(StudioDocument $document, StudioDocumentVersion $version, ?string $uploaded = null, ?int $timeout = null): array
    {
        $uploaded ??= self::uploadedFormat($document);
        $own = ['path' => (string) $version->storage_path, 'format' => (string) $version->format, 'conversion' => null, 'flagged' => false, 'kept' => null];

        if (! ($uploaded === StudioDocument::FORMAT_DOC && $version->format === StudioDocument::FORMAT_DOCX)) {
            return $own;
        }

        $path = $this->convertedPath($version);
        if ($this->storage->exists($path)) {
            return ['path' => $path, 'format' => StudioDocument::FORMAT_DOC, 'conversion' => self::CONVERTED, 'flagged' => $this->storage->exists($path . self::FLAG)];
        }
        if ($this->storage->exists($path . self::KEPT)) {
            return ['conversion' => self::KEPT_DOCX, 'kept' => self::keptReason(json_decode((string) $this->storage->get($path . self::KEPT), true))] + $own;
        }

        if ($timeout !== null && $timeout <= 0) {
            return ['conversion' => self::FAILED] + $own;
        }
        if (! $this->engine->convertsToDoc()) {
            return ['conversion' => self::UNAVAILABLE] + $own;
        }

        try {
            $answer = $this->engine->convert(
                EngineFile::fromVersion($version, 'document.docx'),
                StudioDocument::FORMAT_DOC,
                false,
                min($timeout ?? self::CONVERT_TIMEOUT_SECONDS, self::CONVERT_TIMEOUT_SECONDS),
            );
            $doc = base64_decode((string) ($answer['output_b64'] ?? ''), true);
            if (! is_string($doc) || ! str_starts_with($doc, self::OLE_MAGIC)) {
                throw DocsEngineException::invalidResponse('convert', 'no DOC in the answer');
            }
        } catch (DocsEngineException $exception) {
            Log::warning('Studio DOC conversion failed', ['version_id' => $version->id, 'code' => $exception->errorCode, 'error' => $exception->getMessage()]);

            return ['conversion' => self::FAILED] + $own;
        } catch (Throwable $exception) {
            Log::error('Studio DOC conversion failed', ['version_id' => $version->id, 'error' => $exception->getMessage()]);

            return ['conversion' => self::FAILED] + $own;
        }

        $verdict = self::verdict($answer['check'] ?? null);
        $check = is_array($answer['check'] ?? null) ? (string) json_encode(array_intersect_key($answer['check'], array_flip(['ok', 'reason_codes'])), JSON_UNESCAPED_UNICODE) : '{}';
        if ($verdict === self::FAILED) {
            // The check could not run: not shipped unchecked, tried again next time.
            Log::warning('Studio DOC conversion unchecked', ['version_id' => $version->id, 'check' => $check]);

            return ['conversion' => self::FAILED] + $own;
        }
        if ($verdict === self::KEPT_DOCX) {
            Log::info('Studio DOC conversion changed the content', ['version_id' => $version->id, 'check' => $check]);
            $this->storage->put($path . self::KEPT, $check);

            return ['conversion' => self::KEPT_DOCX, 'kept' => self::keptReason($answer['check'] ?? null)] + $own;
        }

        $this->storage->put($path, $doc);
        if ($verdict === self::FLAGGED) {
            $this->storage->put($path . self::FLAG, $check);
        }

        return ['path' => $path, 'format' => StudioDocument::FORMAT_DOC, 'conversion' => self::CONVERTED, 'flagged' => $verdict === self::FLAGGED];
    }

    /**
     * What the engine's check of the DOC says: converted (no check, or it
     * passed), flagged (layout alone), kept_docx (the content changed) or
     * failed (the check could not run).
     */
    public static function verdict(mixed $check): string
    {
        if (! is_array($check) || ($check['ok'] ?? true) !== false) {
            return self::CONVERTED;
        }
        $codes = array_values(array_filter((array) ($check['reason_codes'] ?? []), 'is_string'));
        if (in_array('doc_check_unavailable', $codes, true)) {
            return self::FAILED;
        }
        $textSame = ! is_array($check['text'] ?? null) || ($check['text']['ok'] ?? true) !== false;

        return $codes !== [] && array_diff($codes, self::LAYOUT_CODES) === [] && $textSame ? self::FLAGGED : self::KEPT_DOCX;
    }

    /**
     * Why a DOC was not shipped, in what a person can check: `words_moved`
     * (words out of their place, a table's columns swapped), `image_lost`
     * (a picture missing or moved), or `content` (the text itself differs,
     * or anything else).
     */
    public static function keptReason(mixed $check): string
    {
        $codes = is_array($check) ? array_values(array_filter((array) ($check['reason_codes'] ?? []), 'is_string')) : [];
        $textChanged = in_array('doc_text_changed', $codes, true) || (is_array($check['text'] ?? null) && ($check['text']['ok'] ?? true) === false);

        return match (true) {
            $textChanged => 'content',
            in_array('doc_images_lost', $codes, true) => 'image_lost',
            in_array('doc_words_moved', $codes, true) => 'words_moved',
            default => 'content',
        };
    }

    /**
     * The `studio.export.*` key that says what became of a file: `conversion.<key>`
     * in the report, `download_<key>` for a single download.
     *
     * @param  array{conversion: ?string, flagged?: bool, kept?: ?string}  $file
     */
    public static function noteKey(array $file): string
    {
        return match (true) {
            (bool) ($file['flagged'] ?? false) => self::FLAGGED,
            $file['conversion'] === self::KEPT_DOCX && in_array($file['kept'] ?? null, ['words_moved', 'image_lost'], true) => self::KEPT_DOCX . '_' . $file['kept'],
            default => (string) $file['conversion'],
        };
    }

    /** The check's codes that say only the layout moved. */
    private const LAYOUT_CODES = ['doc_render_changed'];

    /** Beside a converted DOC whose check found a difference of layout. */
    private const FLAG = '.check.json';

    /** Beside the DOC path of a version whose conversion changed the content: the DOCX goes out. */
    private const KEPT = '.kept-docx.json';

    /** Next to the version, never in its place: `…/v2/as-doc/name.doc`. */
    private function convertedPath(StudioDocumentVersion $version): string
    {
        $path = (string) $version->storage_path;

        return dirname($path) . '/as-doc/' . pathinfo($path, PATHINFO_FILENAME) . '.doc';
    }
}
