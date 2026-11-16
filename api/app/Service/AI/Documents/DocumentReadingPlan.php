<?php

namespace App\Service\AI\Documents;

use App\Service\AI\AiAttachment;
use App\Service\AI\AiAttachmentMessage;
use App\Service\AI\AiAttachmentTypes;
use Illuminate\Support\Facades\Log;

/**
 * How the attachments of one request are divided between reading calls.
 *
 * One call asked to transcribe a long form does not fail loudly. It reads the
 * first pages carefully, runs short of answer, and returns a smaller form that
 * looks finished - which is what an author holding a twenty-page paper form
 * saw, and described as "just the first page". So a long document is cut into
 * pages (a tall screenshot into screen-sized slices, a long Word file into
 * stretches of text), the pages are dealt out into parts of a page or two
 * each, and every part is read by its own call. Joined in order, the parts are
 * the whole document; a part that still fails is named to the author rather
 * than lost.
 *
 * A request of two pages or fewer is one part, read exactly as before.
 *
 * The plan owns temporary copies of the PDFs it cuts. Call dispose() when done.
 */
final class DocumentReadingPlan
{
    /** A request this light is read in one call, as it always was. */
    public const SINGLE_CALL_WEIGHT = 2;

    /**
     * No part is lighter than this unless the document runs out.
     *
     * A page each, up to `max_parts`: the parts are read side by side, so the
     * reading takes as long as its densest part, and a dense page - a health
     * declaration's table of yes/no questions - is a long answer on its own.
     * Two of them in one part outran both the answer's token budget and the
     * socket's wait (B-H12).
     */
    public const MIN_PART_WEIGHT = 1;

    public const DEFAULT_MAX_PAGES = 40;

    public const DEFAULT_MAX_PARTS = 20;

    /** Approximate extracted-text chunk size; not a count of printed Word pages. */
    public const TEXT_SEGMENT_CHARS = 3000;

    /**
     * @var array<int, array<string, mixed>> what each attachment was read into, by index
     */
    private array $sources = [];

    /** @var list<DocumentUnit> */
    private array $units = [];

    /** @var list<DocumentUnit> units past the page ceiling, reported rather than read */
    private array $omitted = [];

    /** @var list<DocumentPart> */
    private array $parts = [];

    /** @var array<string, string> sub-documents already cut, by range */
    private array $cutPdfs = [];

    /** @var list<string> */
    private array $temporaryFiles = [];

    /**
     * @param  list<AiAttachment>  $attachments
     */
    private function __construct(
        private readonly array $attachments,
        private readonly PdfPageTool $pdf,
    ) {
    }

    /**
     * @param  array<int, AiAttachment>  $attachments
     */
    public static function for(
        array $attachments,
        ?int $maxPages = null,
        ?int $maxParts = null,
        ?PdfPageTool $pdf = null,
        ?ImageTiler $tiler = null,
    ): self {
        $attachments = array_values(array_filter(
            $attachments,
            static fn ($attachment) => $attachment instanceof AiAttachment,
        ));

        $plan = new self($attachments, $pdf ?? new PdfPageTool());
        $plan->read($tiler ?? new ImageTiler());
        $plan->cap(max(1, $maxPages ?? self::DEFAULT_MAX_PAGES));
        $plan->divide(max(1, $maxParts ?? self::DEFAULT_MAX_PARTS));

        return $plan;
    }

    /**
     * Sized from configuration, for the code paths that run inside the app.
     *
     * @param  array<int, AiAttachment>  $attachments
     */
    public static function configured(array $attachments): self
    {
        return self::for(
            $attachments,
            (int) config('services.openai.document_reading.max_pages', self::DEFAULT_MAX_PAGES),
            (int) config('services.openai.document_reading.max_parts', self::DEFAULT_MAX_PARTS),
        );
    }

    public function __destruct()
    {
        $this->dispose();
    }

    /**
     * @return list<AiAttachment>
     */
    public function attachments(): array
    {
        return $this->attachments;
    }

    /**
     * @return list<DocumentPart>
     */
    public function parts(): array
    {
        return $this->parts;
    }

    public function isSplit(): bool
    {
        return count($this->parts) > 1;
    }

    /** Pages, slices and stretches of text the parts will read between them. */
    public function weight(): int
    {
        return array_sum(array_map(static fn (DocumentUnit $unit) => $unit->weight(), $this->units));
    }

    /**
     * What the page ceiling kept out, as spans.
     *
     * @return list<array{attachment: int, kind: string, from: int, to: int, of: int, reason: ?string}>
     */
    public function omitted(): array
    {
        return (new DocumentPart($this->omitted, 0, false))->spans();
    }

    /**
     * The user message for one part: its share of each attachment, then the
     * request.
     *
     * @return list<array<string, mixed>>
     */
    public function messageFor(DocumentPart $part, string $request): array
    {
        $pieces = [];

        foreach ($part->spans() as $span) {
            $index = $span['attachment'];
            $attachment = $this->attachments[$index];
            $piece = ['index' => $index + 1, 'attachment' => $attachment];

            if ($span['kind'] === DocumentUnit::UNREADABLE) {
                $pieces[] = $piece + ['unreadable' => (string) $span['reason']];

                continue;
            }

            $source = $this->sources[$index];

            if ($span['kind'] === DocumentUnit::WHOLE) {
                $pieces[] = $piece + ['content' => [$source['content']]];

                continue;
            }

            $pieces[] = $piece + $this->cutPiece($span, $source, $attachment);
        }

        return AiAttachmentMessage::buildPieces($pieces, $request);
    }

    /**
     * One line per span, naming what the part is responsible for, for the
     * part's own instructions and for the report of anything that failed.
     *
     * @param  list<array{attachment: int, kind: string, from: int, to: int, of: int, reason: ?string}>  $spans
     * @return list<string>
     */
    public function describe(array $spans): array
    {
        $lines = [];

        foreach ($spans as $span) {
            $attachment = $this->attachments[$span['attachment']] ?? null;
            $name = $attachment?->name ?? '';
            $label = sprintf('attachment %d ("%s")', $span['attachment'] + 1, str_replace('"', "'", $name));
            $range = $span['from'] === $span['to'] ? (string) $span['from'] : "{$span['from']}-{$span['to']}";

            $lines[] = match ($span['kind']) {
                DocumentUnit::PAGE => "{$label}: page" . ($span['from'] === $span['to'] ? '' : 's') . " {$range} of {$span['of']}",
                DocumentUnit::SLICE => "{$label}: slice" . ($span['from'] === $span['to'] ? '' : 's') . " {$range} of {$span['of']}, counted from the top",
                DocumentUnit::TEXT => "{$label}: text part" . ($span['from'] === $span['to'] ? '' : 's') . " {$range} of {$span['of']}",
                DocumentUnit::UNREADABLE => "{$label}: could not be opened",
                default => "{$label}: the whole file",
            };
        }

        return $lines;
    }

    /**
     * What the author needs to be told was not read: pages past the ceiling,
     * the parts that failed with nothing read, and the parts read only up to a
     * point - with the last thing read from them, so the author knows where the
     * missing questions start. Null when nothing is missing.
     *
     * Shaped for the author: which file, which pages, and why. Neighbouring
     * pages missing for the same reason are one range ("pages 11-14"), not a
     * line each.
     *
     * @param  list<DocumentPart>  $failed
     * @param  list<array{0: DocumentPart, 1: ?string}>  $partial  each part read up to a point, with the label of the last thing read from it
     * @return array{pages_total: int, pages_read: int, missing: list<array<string, mixed>>}|null
     */
    public function gapReport(array $failed, array $partial = []): ?array
    {
        $missing = [];

        foreach ($failed as $part) {
            foreach ($part->spans() as $span) {
                if ($span['kind'] !== DocumentUnit::UNREADABLE) {
                    $missing[] = $this->gapEntry($span, 'failed');
                }
            }
        }

        foreach ($partial as [$part, $after]) {
            foreach ($part->spans() as $span) {
                if ($span['kind'] !== DocumentUnit::UNREADABLE) {
                    $missing[] = $this->gapEntry($span, 'partial') + ['after' => $after];
                }
            }
        }

        foreach ($this->omitted() as $span) {
            $missing[] = $this->gapEntry($span, 'page_limit');
        }

        if ($missing === []) {
            return null;
        }

        usort($missing, static fn (array $a, array $b) => [$a['attachment'], $a['from']] <=> [$b['attachment'], $b['from']]);
        $missing = self::joinNeighbours($missing);
        $lost = array_sum(array_map(static fn (array $gap) => $gap['to'] - $gap['from'] + 1, $missing));
        $total = $this->weight() + array_sum(array_map(static fn (DocumentUnit $unit) => $unit->weight(), $this->omitted));

        return [
            'pages_total' => $total,
            'pages_read' => max(0, $total - $lost),
            'missing' => $missing,
        ];
    }

    /**
     * Delete the temporary copies of the PDFs. Safe to call more than once.
     */
    public function dispose(): void
    {
        foreach ($this->temporaryFiles as $path) {
            @unlink($path);
        }

        $this->temporaryFiles = [];
        $this->cutPdfs = [];
    }

    /**
     * One range for pages of one file that are missing side by side for the
     * same reason. A part read up to a point stays its own: what was read of it
     * is named by its own last question.
     *
     * @param  list<array<string, mixed>>  $missing  in document order
     * @return list<array<string, mixed>>
     */
    private static function joinNeighbours(array $missing): array
    {
        $joined = [];

        foreach ($missing as $gap) {
            $last = $joined === [] ? null : $joined[count($joined) - 1];

            if ($last !== null
                && $gap['reason'] !== 'partial'
                && $last['reason'] === $gap['reason']
                && $last['attachment'] === $gap['attachment']
                && $last['kind'] === $gap['kind']
                && $last['to'] + 1 === $gap['from']) {
                $joined[count($joined) - 1]['to'] = $gap['to'];

                continue;
            }

            $joined[] = $gap;
        }

        return $joined;
    }

    /**
     * @param  array{attachment: int, kind: string, from: int, to: int, of: int, reason: ?string}  $span
     */
    private function gapEntry(array $span, string $reason): array
    {
        return [
            'attachment' => $span['attachment'] + 1,
            'name' => $this->attachments[$span['attachment']]->name ?? '',
            'kind' => $span['kind'],
            'from' => $span['from'],
            'to' => $span['to'],
            'of' => $span['of'],
            'reason' => $reason,
        ];
    }

    /**
     * Cut every attachment into units.
     */
    private function read(ImageTiler $tiler): void
    {
        foreach ($this->attachments as $index => $attachment) {
            try {
                $this->units = [...$this->units, ...$this->unitsOf($index, $attachment, $tiler)];
            } catch (\RuntimeException $unreadable) {
                AiAttachmentMessage::logUnreadable($attachment, $unreadable);
                $this->units[] = new DocumentUnit($index, DocumentUnit::UNREADABLE, reason: $unreadable->getMessage());
            }
        }
    }

    /**
     * @return list<DocumentUnit>
     */
    private function unitsOf(int $index, AiAttachment $attachment, ImageTiler $tiler): array
    {
        $mimeType = $attachment->mimeType;

        if (in_array($mimeType, AiAttachmentMessage::UNREADABLE_IMAGE_MIMES, true)) {
            throw new \RuntimeException(AiAttachmentMessage::UNREADABLE_IMAGE_REASON);
        }

        $contents = $attachment->contents();
        $documentText = AiAttachmentMessage::documentText($contents, $mimeType, $attachment->name);

        if ($documentText !== null) {
            $segments = (new TextSegmenter())->segments($documentText->text, self::TEXT_SEGMENT_CHARS);

            if (count($segments) > 1) {
                $this->sources[$index] = ['segments' => $segments, 'document_text' => $documentText];

                return $this->cutUnits($index, DocumentUnit::TEXT, count($segments));
            }

            $this->sources[$index] = ['content' => AiAttachmentMessage::extractedDocumentText($documentText, $attachment->name)];

            return [new DocumentUnit($index, DocumentUnit::WHOLE)];
        }

        if (AiAttachmentTypes::isDocument($mimeType)) {
            $path = $this->temporaryCopy($contents);
            $pages = $path === null ? null : $this->pdf->pageCount($path);

            if ($path !== null && $pages !== null && $pages > 1) {
                $this->sources[$index] = ['path' => $path];

                return $this->cutUnits($index, DocumentUnit::PAGE, $pages);
            }

            $this->sources[$index] = ['content' => AiAttachmentMessage::pdfPart($contents, $attachment->name, $mimeType)];

            return [new DocumentUnit($index, DocumentUnit::WHOLE)];
        }

        if (AiAttachmentTypes::isImage($mimeType)) {
            $slices = $tiler->tiles($contents, $mimeType);

            if ($slices !== null) {
                $this->sources[$index] = ['slices' => $slices];

                return $this->cutUnits($index, DocumentUnit::SLICE, count($slices));
            }
        }

        $this->sources[$index] = ['content' => AiAttachmentMessage::partFor($contents, $mimeType, $attachment->name)];

        return [new DocumentUnit($index, DocumentUnit::WHOLE)];
    }

    /**
     * @return list<DocumentUnit>
     */
    private function cutUnits(int $index, string $kind, int $count): array
    {
        $units = [];

        for ($number = 1; $number <= $count; $number++) {
            $units[] = new DocumentUnit($index, $kind, $number, $count);
        }

        return $units;
    }

    /**
     * Keep the first `$maxPages` units that cost something to read.
     */
    private function cap(int $maxPages): void
    {
        $kept = [];
        $weight = 0;

        foreach ($this->units as $unit) {
            if ($unit->weight() > 0 && $weight + $unit->weight() > $maxPages) {
                $this->omitted[] = $unit;

                continue;
            }

            $weight += $unit->weight();
            $kept[] = $unit;
        }

        $this->units = $kept;
    }

    /**
     * Deal the units out into parts of about equal weight, in order.
     */
    private function divide(int $maxParts): void
    {
        $total = $this->weight();

        if ($total <= self::SINGLE_CALL_WEIGHT) {
            $this->parts = [new DocumentPart($this->units, 0, true)];

            return;
        }

        $partWeight = max(self::MIN_PART_WEIGHT, (int) ceil($total / $maxParts));
        $remainingParts = (int) ceil($total / $partWeight);
        $remainingWeight = $total;
        $current = [];
        $currentWeight = 0;
        $start = 0;
        $quota = (int) ceil($remainingWeight / $remainingParts);

        foreach ($this->units as $position => $unit) {
            if ($currentWeight >= $quota && $unit->weight() > 0 && $current !== []) {
                $this->parts[] = new DocumentPart($current, $start, $this->parts === []);
                $remainingWeight -= $currentWeight;
                $remainingParts = max(1, $remainingParts - 1);
                $quota = (int) ceil($remainingWeight / $remainingParts);
                $current = [];
                $currentWeight = 0;
                $start = $position;
            }

            $current[] = $unit;
            $currentWeight += $unit->weight();
        }

        if ($current !== []) {
            $this->parts[] = new DocumentPart($current, $start, $this->parts === []);
        }
    }

    /**
     * A cut attachment's share of one part: the pieces it owns, plus the one
     * just before them so a table or a section that runs on from the previous
     * page is read with its heading in view.
     *
     * @param  array{attachment: int, kind: string, from: int, to: int, of: int, reason: ?string}  $span
     * @param  array<string, mixed>  $source
     * @return array{attributes?: array<string, string|int>, content: list<array<string, mixed>>}
     */
    private function cutPiece(array $span, array $source, AiAttachment $attachment): array
    {
        ['kind' => $kind, 'from' => $from, 'to' => $to, 'of' => $of] = $span;
        $whole = $from === 1 && $to === $of;
        $shownFrom = $from > 1 ? $from - 1 : $from;

        if ($kind === DocumentUnit::PAGE) {
            if ($whole) {
                return ['content' => [AiAttachmentMessage::pdfPart((string) file_get_contents($source['path']), $attachment->name)]];
            }

            $cut = $this->cutPdf($source['path'], $shownFrom, $to);

            // No page tool, or a file it would not cut: the whole document goes,
            // with this part's pages named, which costs more but reads the same.
            return [
                'attributes' => [
                    'page_count' => $of,
                    'pages_in_file' => $cut === null ? "1-{$of}" : "{$shownFrom}-{$to}",
                    'transcribe_pages' => "{$from}-{$to}",
                ],
                'content' => [AiAttachmentMessage::pdfPart($cut ?? (string) file_get_contents($source['path']), $attachment->name)],
            ];
        }

        if ($kind === DocumentUnit::SLICE) {
            $shownFrom = $whole ? 1 : $shownFrom;
            $images = [];

            for ($number = $shownFrom; $number <= $to; $number++) {
                $slice = $source['slices'][$number - 1];
                $images[] = AiAttachmentMessage::imagePart($slice['bytes'], $slice['mime']);
            }

            return [
                'attributes' => [
                    'slice_count' => $of,
                    'slices_attached' => "{$shownFrom}-{$to}",
                    'transcribe_slices' => "{$from}-{$to}",
                ],
                'content' => $images,
            ];
        }

        if ($whole) {
            return ['content' => [AiAttachmentMessage::extractedDocumentText($source['document_text'], $attachment->name)]];
        }

        $text = [];

        for ($number = $shownFrom; $number <= $to; $number++) {
            $text[] = "--- text part {$number} of {$of} ---\n" . $source['segments'][$number - 1];
        }

        return [
            'attributes' => [
                'text_part_count' => $of,
                'text_parts_attached' => "{$shownFrom}-{$to}",
                'transcribe_text_parts' => "{$from}-{$to}",
            ],
            'content' => [AiAttachmentMessage::extractedDocumentText(
                new \App\Service\AI\DocumentText\ExtractedDocumentText(
                    implode("\n\n", $text),
                    $source['document_text']->kind,
                    $source['document_text']->description,
                ),
                $attachment->name,
            )],
        ];
    }

    private function cutPdf(string $path, int $first, int $last): ?string
    {
        $key = "{$path}:{$first}-{$last}";

        if (! array_key_exists($key, $this->cutPdfs)) {
            $this->cutPdfs[$key] = $this->pdf->extract($path, $first, $last) ?? '';

            if ($this->cutPdfs[$key] === '') {
                // Still read correctly, but every part now carries - and pays
                // for - the whole file. Worth knowing when it is every file.
                Log::warning('A long PDF could not be cut into pages; its parts carry the whole file', [
                    'page_tool_available' => $this->pdf->available(),
                    'pages' => "{$first}-{$last}",
                ]);
            }
        }

        return $this->cutPdfs[$key] === '' ? null : $this->cutPdfs[$key];
    }

    private function temporaryCopy(string $contents): ?string
    {
        $path = tempnam(sys_get_temp_dir(), 'formy-ai-document-');

        if ($path === false || @file_put_contents($path, $contents) === false) {
            return null;
        }

        $this->temporaryFiles[] = $path;

        return $path;
    }
}
