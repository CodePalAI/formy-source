<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeFilePage;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\EmployeeStorage;
use App\Service\Employees\FileNames;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;
use ZipArchive;

/**
 * The whole employee file as one ZIP: a folder per station
 * ("170 תעודת זהות/170_תעודת זהות_…pdf"), pages nobody filed yet under
 * `_לא_מתויק/`, and the summary at the root when PDFs can be typeset.
 * Names are UTF-8 in the archive. The ZIP is kept privately for a few
 * minutes, for its signed link only.
 */
class CaseArchiveBuilder
{
    public const UNFILED_FOLDER = '_לא_מתויק';

    private const KEEP_MINUTES = 15;

    public function __construct(
        private EmployeeStorage $storage,
        private ItemPdfBuilder $items,
        private SummaryPdfRenderer $summary,
        private PdfHtml $pdf,
    ) {
    }

    /**
     * @return array{path: string, filename: string, documents: int, skipped: int}
     */
    public function build(EmployeeCase $case, bool $withSensitive): array
    {
        if (! class_exists(ZipArchive::class)) {
            throw new RuntimeException('zip extension missing');
        }
        $case->loadMissing(['workspace', 'contractType', 'items.documentType']);
        $this->prune($case);

        $local = tempnam(sys_get_temp_dir(), 'emp-zip-');
        if ($local === false) {
            throw new RuntimeException('no temporary file');
        }
        $zip = new ZipArchive();
        if ($zip->open($local, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            @unlink($local);

            throw new RuntimeException('zip open failed');
        }

        $documents = 0;
        $skipped = [];
        $real = $this->pdf->real();

        try {
            foreach (CasePresenter::sortItems($case->items) as $item) {
                /** @var EmployeeCaseItem $item */
                $item->setRelation('case', $case);
                if (! $real && $this->items->needsChromium($item)) {
                    if ($item->submitted_at !== null || ! empty($item->data)) {
                        $skipped[] = (string) $item->documentType?->name;
                    }

                    continue;
                }
                try {
                    $document = $this->items->build($item);
                } catch (PdfUnavailable) {
                    $skipped[] = (string) $item->documentType?->name;

                    continue;
                }
                if ($document === null || ! $this->storage->exists($document['path'])) {
                    continue;
                }
                $this->add($zip, FileNames::folder($item->documentType) . '/' . $document['filename'], $this->storage->get($document['path']));
                $documents++;
            }

            $documents += $this->addUnfiled($zip, $case, $skipped);

            if ($real) {
                try {
                    $this->add($zip, FileNames::summary($case), $this->summary->render($case, $withSensitive));
                } catch (PdfUnavailable) {
                    $skipped[] = 'סיכום קליטה';
                }
            }

            $note = $this->note($documents, $skipped);
            if ($note !== null) {
                $this->add($zip, 'קרא_אותי.txt', $note);
            }

            if (! $zip->close()) {
                throw new RuntimeException('zip close failed');
            }

            $path = $this->storage->casePrefix($case) . '/exports/' . Str::uuid() . '.zip';
            $this->storage->put($path, (string) file_get_contents($local));
        } finally {
            @unlink($local);
        }

        return ['path' => $path, 'filename' => FileNames::archive($case), 'documents' => $documents, 'skipped' => count($skipped)];
    }

    /**
     * Pages nobody filed, and proposals nobody confirmed: one PDF each. A page
     * that cannot be cut out of its PDF here is named in the note instead.
     *
     * @param  list<string>  $skipped
     */
    private function addUnfiled(ZipArchive $zip, EmployeeCase $case, array &$skipped): int
    {
        $pages = EmployeeFilePage::query()
            ->where('case_id', $case->id)
            ->where('ignored', false)
            ->with('file')
            ->orderBy('id')
            ->get()
            ->filter(fn (EmployeeFilePage $p) => $p->item_id === null
                || ($p->confirmed_at === null && (int) $p->file?->item_id !== (int) $p->item_id))
            ->values();

        $added = 0;
        foreach ($pages as $n => $page) {
            try {
                $bytes = $this->items->page($page);
            } catch (PdfUnavailable) {
                $skipped[] = 'עמוד לא מתויק ' . ($n + 1);
                $bytes = null;
            } catch (Throwable $exception) {
                Log::info('An unfiled employee page could not be added to the archive', ['exception' => $exception::class]);
                $bytes = null;
            }
            if ($bytes === null) {
                continue;
            }
            $this->add($zip, self::UNFILED_FOLDER . '/' . ItemPdfBuilder::unfiledName($case, $n + 1), $bytes);
            $added++;
        }

        return $added;
    }

    private function add(ZipArchive $zip, string $name, string $bytes): void
    {
        if (! $zip->addFromString($name, $bytes, ZipArchive::FL_OVERWRITE | ZipArchive::FL_ENC_UTF_8)) {
            throw new RuntimeException('zip add failed');
        }
    }

    /** @param list<string> $skipped */
    private function note(int $documents, array $skipped): ?string
    {
        $lines = [];
        if ($documents === 0) {
            $lines[] = 'אין עדיין מסמכים בתיק.';
        }
        $skipped = array_values(array_unique(array_filter($skipped)));
        if ($skipped !== []) {
            $lines[] = 'המסמכים הבאים לא נכללו כי לא ניתן להפיק מהם PDF כרגע. אפשר להוריד אותם מאוחר יותר מתוך תיק העובד:';
            foreach ($skipped as $name) {
                $lines[] = '- ' . $name;
            }
        }

        return $lines === [] ? null : implode("\r\n", $lines) . "\r\n";
    }

    /** Exports older than a few minutes have served their link. */
    private function prune(EmployeeCase $case): void
    {
        $prefix = $this->storage->casePrefix($case) . '/exports';
        try {
            $disk = $this->storage->disk();
            foreach ($disk->files($prefix) as $old) {
                if ($disk->lastModified($old) < now()->subMinutes(self::KEEP_MINUTES)->getTimestamp()) {
                    $this->storage->delete($old);
                }
            }
        } catch (Throwable) {
            // Pruning is housekeeping; the export itself must not fail on it.
        }
    }
}
