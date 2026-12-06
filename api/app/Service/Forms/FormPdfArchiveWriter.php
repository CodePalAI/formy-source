<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Str;
use RuntimeException;
use ZipArchive;

/**
 * Formy — many blank forms, one ZIP of print-ready PDFs.
 *
 * The single-form download already exists; this is the same render repeated,
 * which is what an organisation that keeps a library of printable forms
 * actually needs after a bulk edit. Re-exporting the set is the last step of
 * "change the sentence everywhere", and doing it one download at a time is not
 * a step, it is an afternoon.
 *
 * Renders are streamed straight into the archive rather than collected in
 * memory first: six hundred A4 PDFs is comfortably more than a worker's memory
 * limit, and the whole point of this class is that the set is large.
 */
class FormPdfArchiveWriter
{
    public function __construct(private SubmissionPdfRenderer $renderer)
    {
    }

    /**
     * Whether this deployment can produce real PDFs at all.
     *
     * Checked before a job is queued as well as inside it. An archive of six
     * hundred blank pages is worse than an error, because it looks like it
     * worked.
     */
    public static function supported(): bool
    {
        return (bool) config('pdf.enabled', false) && app(PdfDriver::class)->producesRealPdfs();
    }

    /**
     * Write the archive at `$path`.
     *
     * `$onProgress` is called after each form with the number processed so far.
     * Individual failures are collected and reported rather than thrown: one
     * form whose render fails should not cost the user the other 599.
     *
     * @param  iterable<Form>  $forms
     * @param  callable(int):void|null  $onProgress
     * @return array{written:int, failed:array<int, array{id:int, title:?string}>}
     */
    public function write(string $path, iterable $forms, ?callable $onProgress = null): array
    {
        $zip = new ZipArchive();

        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
            throw new RuntimeException('Cannot create form PDF archive.');
        }

        $written = 0;
        $processed = 0;
        $failed = [];
        $manifest = [];
        $usedNames = [];

        try {
            foreach ($forms as $form) {
                $processed++;

                try {
                    $bytes = $this->renderer->renderForm($form);
                    $entry = $this->entryName($form, $usedNames);

                    $zip->addFromString($entry, $bytes);
                    $written++;

                    $manifest[] = [
                        'form_id' => $form->id,
                        'title' => $form->title,
                        'file' => $entry,
                    ];
                } catch (\Throwable $exception) {
                    $failed[] = ['id' => $form->id, 'title' => $form->title];
                }

                if ($onProgress !== null) {
                    $onProgress($processed);
                }
            }

            // A manifest because the filenames are derived from titles and are
            // therefore lossy: this is the only place the mapping back to a
            // form id survives.
            $zip->addFromString('manifest.jsonl', collect($manifest)
                ->map(fn (array $row) => json_encode($row, JSON_UNESCAPED_UNICODE))
                ->implode("\n"));
        } finally {
            $zip->close();
        }

        return ['written' => $written, 'failed' => $failed];
    }

    /**
     * A filename inside the archive that a person can recognise.
     *
     * Titles are Hebrew and frequently duplicated across a form library, so the
     * name is sanitised for the filesystem and then de-duplicated with a
     * counter — two forms called "בקשה לקצבה" must not silently become one
     * entry in the ZIP.
     *
     * @param  array<string, int>  $usedNames
     */
    private function entryName(Form $form, array &$usedNames): string
    {
        $title = trim((string) ($form->title ?? ''));
        $safe = preg_replace('/[\/\\\\:*?"<>|\x00-\x1F]+/u', ' ', $title);
        $safe = trim(preg_replace('/\s+/u', ' ', (string) $safe));

        if ($safe === '') {
            $safe = 'form-' . $form->id;
        }

        $safe = Str::limit($safe, 80, '');
        $key = mb_strtolower($safe);

        if (isset($usedNames[$key])) {
            $usedNames[$key]++;
            $safe .= ' (' . $usedNames[$key] . ')';
        } else {
            $usedNames[$key] = 1;
        }

        return $safe . '.pdf';
    }
}
