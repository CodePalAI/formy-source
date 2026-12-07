<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeeSettings;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\EmployeeStorage;
use App\Service\Employees\FileNames;
use App\Service\Employees\SubFormFields;
use Illuminate\Support\Collection;
use Throwable;

/**
 * One station of the employee file as one document, named
 * `{index}_{name}_{employee}_{id}.pdf`:
 *
 * - uploads (and a pension handed in as an existing fund's form): the pages
 *   filed under it, cut from their originals with qpdf, photos wrapped by
 *   JpegPdfWriter, plus the confirmation/signature page when it has one;
 * - a sub-form: the answers typeset in Hebrew;
 * - the contract: its page images with the hire's values in the spots and a
 *   closing confirmation page;
 * - a pension choice: a one-page "בחירת קופת פנסיה".
 *
 * A text-only upload (a DOCX) is handed over as it is. Renders are cached
 * under the case, keyed by everything they show.
 */
class ItemPdfBuilder
{
    public function __construct(
        private EmployeeStorage $storage,
        private PdfHtml $pdf,
        private PdfAssembler $assembler,
    ) {
    }

    /**
     * The item's document: a storage path, the download name and its type,
     * or null when there is nothing to show yet.
     *
     * @return array{path: string, filename: string, mime: string}|null
     *
     * @throws PdfUnavailable when this needs Chromium or qpdf and the deployment has neither
     */
    public function build(EmployeeCaseItem $item): ?array
    {
        $item->loadMissing(['documentType', 'case.workspace', 'case.contractType']);
        $type = $item->documentType;
        $case = $item->case;
        if ($type === null || $case === null) {
            return null;
        }

        $pages = $this->pages($item);
        $files = collect();
        $mode = self::pensionMode($item);
        $fromPages = $type->kind === EmployeeDocumentType::KIND_UPLOAD
            || ($type->kind === EmployeeDocumentType::KIND_PENSION && $mode !== 'choose');

        if ($fromPages) {
            if ($pages->isEmpty()) {
                return null;
            }
            $files = EmployeeFile::query()->whereIn('id', $pages->pluck('file_id')->unique()->all())->get()->keyBy('id');
            $convertible = $pages->filter(fn (EmployeeFilePage $p) => $files->get($p->file_id)?->pdf_path !== null || $p->image_path !== null);
            if ($convertible->isEmpty()) {
                $original = $files->first();

                return $original === null ? null : [
                    'path' => $original->path,
                    'filename' => FileNames::document($type, $case, self::extension($original)),
                    'mime' => $original->mime,
                ];
            }
        } elseif ($type->kind === EmployeeDocumentType::KIND_CONTRACT && $case->contractType === null) {
            return null;
        } elseif ($item->submitted_at === null && empty($item->data) && $item->signature_path === null && $item->confirmed_at === null) {
            return null;
        }

        $path = $this->storage->casePrefix($case) . '/renders/item-' . $item->id . '-' . $this->fingerprint($item, $pages) . '.pdf';
        $result = ['path' => $path, 'filename' => FileNames::document($type, $case), 'mime' => 'application/pdf'];
        if ($this->storage->exists($path)) {
            return $result;
        }

        $bytes = match (true) {
            $fromPages => $this->fromPages($item, $pages, $files),
            $type->kind === EmployeeDocumentType::KIND_FILL => $this->pdf->render('item-fill', $this->fillData($item)),
            $type->kind === EmployeeDocumentType::KIND_CONTRACT => $this->pdf->render('item-contract', $this->contractData($item)),
            default => $this->pdf->render('item-pension', $this->pensionData($item)),
        };

        $this->forgetRenders($case, $item);
        $this->storage->put($path, $bytes);

        return $result;
    }

    /**
     * The pages that belong to the item: filed under it, not set aside, and
     * either uploaded for it or confirmed there (a smart-filing proposal is
     * not the item's until the hire or HR confirms it).
     *
     * @return Collection<int, EmployeeFilePage>
     */
    public function pages(EmployeeCaseItem $item): Collection
    {
        return EmployeeFilePage::query()
            ->where('case_id', $item->case_id)
            ->where('item_id', $item->id)
            ->where('ignored', false)
            ->with('file:id,item_id,created_at')
            ->get()
            ->filter(fn (EmployeeFilePage $p) => $p->confirmed_at !== null || (int) $p->file?->item_id === (int) $item->id)
            ->sortBy(fn (EmployeeFilePage $p) => [$p->file?->created_at?->getTimestamp() ?? 0, (string) $p->file_id, (int) $p->page_number])
            ->values();
    }

    /** Whether rendering this item needs Chromium. */
    public function needsChromium(EmployeeCaseItem $item): bool
    {
        $kind = $item->documentType?->kind;

        return $kind === EmployeeDocumentType::KIND_FILL
            || $kind === EmployeeDocumentType::KIND_CONTRACT
            || ($kind === EmployeeDocumentType::KIND_PENSION && self::pensionMode($item) === 'choose');
    }

    /**
     * One page's own PDF (its page of the original, or the photo wrapped),
     * or null when the page has nothing stored.
     *
     * @throws PdfUnavailable when the page is in a PDF it cannot be cut out of (no qpdf, or qpdf refused) and has no photo
     */
    public function page(EmployeeFilePage $page): ?string
    {
        $file = $page->file;
        $uncut = false;
        if ($file?->pdf_path !== null && $this->storage->exists($file->pdf_path)) {
            $local = $this->local($this->storage->get($file->pdf_path));
            try {
                $bytes = $file->page_count <= 1 ? @file_get_contents($local) : $this->assembler->merge([['path' => $local, 'pages' => [(int) $page->page_number]]]);
                if (is_string($bytes) && str_starts_with($bytes, '%PDF')) {
                    return $bytes;
                }
                $uncut = $file->page_count > 1;
            } finally {
                @unlink($local);
            }
        }

        if ($page->image_path !== null && $this->storage->exists($page->image_path)) {
            return JpegPdfWriter::write([$this->storage->get($page->image_path)]);
        }

        if ($uncut) {
            throw new PdfUnavailable($this->assembler->available() ? 'pdf_failed' : 'pdf_unavailable');
        }

        return null;
    }

    /**
     * One page as a stored document for its signed link: its PDF (kept under
     * the case's renders, since a page never changes), or the original when
     * the upload has no PDF form (a DOCX).
     *
     * @return array{path: string, filename: string, mime: string}|null
     *
     * @throws PdfUnavailable when the page cannot be cut out of its PDF
     */
    public function pageDocument(EmployeeFilePage $page, EmployeeCase $case): ?array
    {
        $page->loadMissing('file');
        $file = $page->file;
        if ($file === null) {
            return null;
        }
        $filename = $this->pageFilename($page, $case);

        if ($file->pdf_path === null && $page->image_path === null) {
            return $this->storage->exists($file->path) ? [
                'path' => $file->path,
                'filename' => substr($filename, 0, -4) . '.' . self::extension($file),
                'mime' => $file->mime,
            ] : null;
        }
        if ($file->pdf_path !== null && (int) $file->page_count <= 1 && $this->storage->exists($file->pdf_path)) {
            return ['path' => $file->pdf_path, 'filename' => $filename, 'mime' => 'application/pdf'];
        }

        $path = $this->storage->casePrefix($case) . '/renders/page-' . $page->id . '-' . substr(hash('sha256', $file->id . ':' . $page->page_number), 0, 12) . '.pdf';
        if (! $this->storage->exists($path)) {
            $bytes = $this->page($page);
            if ($bytes === null) {
                return null;
            }
            $this->storage->put($path, $bytes);
        }

        return ['path' => $path, 'filename' => $filename, 'mime' => 'application/pdf'];
    }

    /**
     * A page's download name: its station's document name with `_עמ{n}`
     * (n counts the station's pages), or "לא מתויק" when it has no station.
     */
    public function pageFilename(EmployeeFilePage $page, EmployeeCase $case): string
    {
        $item = $page->item_id !== null
            ? EmployeeCaseItem::query()->with('documentType')->where('case_id', $case->id)->find($page->item_id)
            : null;
        if ($item?->documentType === null) {
            return self::unfiledName($case, (int) $page->page_number);
        }
        $item->setRelation('case', $case);
        $position = $this->pages($item)->search(fn (EmployeeFilePage $p) => (int) $p->id === (int) $page->id);
        $number = $position === false ? (int) $page->page_number : $position + 1;

        return substr(FileNames::document($item->documentType, $case), 0, -4) . '_עמ' . $number . '.pdf';
    }

    public static function unfiledName(EmployeeCase $case, int $number): string
    {
        return implode('_', array_filter(['לא מתויק', FileNames::clean($case->full_name), (string) $case->id_number], fn ($p) => $p !== ''))
            . '_עמ' . $number . '.pdf';
    }

    /** @param Collection<string, EmployeeFile> $files */
    private function fromPages(EmployeeCaseItem $item, Collection $pages, Collection $files): string
    {
        $parts = [];
        $temps = [];
        $images = [];

        try {
            foreach ($pages->groupBy('file_id') as $fileId => $group) {
                $file = $files[$fileId] ?? null;
                foreach ($group as $page) {
                    if ($page->image_path !== null && $this->storage->exists($page->image_path)) {
                        $images[] = $this->storage->get($page->image_path);
                    }
                }
                if ($file?->pdf_path !== null && $this->storage->exists($file->pdf_path)) {
                    $temps[] = $local = $this->local($this->storage->get($file->pdf_path));
                    $numbers = $group->pluck('page_number')->map(fn ($n) => (int) $n)->all();
                    $whole = count($numbers) === (int) $file->page_count && $numbers === range(1, (int) $file->page_count);
                    $parts[] = ['path' => $local, 'pages' => $whole ? null : $numbers];
                } elseif ($group->contains(fn (EmployeeFilePage $p) => $p->image_path !== null)) {
                    $jpegs = $group->filter(fn (EmployeeFilePage $p) => $p->image_path !== null && $this->storage->exists($p->image_path))
                        ->map(fn (EmployeeFilePage $p) => $this->storage->get($p->image_path))->values()->all();
                    if ($jpegs !== []) {
                        $temps[] = $local = $this->local(JpegPdfWriter::write($jpegs));
                        $parts[] = ['path' => $local, 'pages' => null];
                    }
                }
            }

            $closing = $this->closingPage($item);
            if ($closing !== null) {
                $temps[] = $local = $this->local($closing);
                $parts[] = ['path' => $local, 'pages' => null];
            }

            $merged = $this->assembler->merge($parts);
            if ($merged !== null) {
                return $merged;
            }
        } finally {
            foreach ($temps as $temp) {
                @unlink($temp);
            }
        }

        // No qpdf: the page images are the document.
        if ($images !== []) {
            return JpegPdfWriter::write($images);
        }

        throw new PdfUnavailable('pdf_failed');
    }

    /** The "handed in" page an upload ends with when it was signed or confirmed (Chromium only). */
    private function closingPage(EmployeeCaseItem $item): ?string
    {
        $type = $item->documentType;
        if (($item->signature_path === null && $item->confirmed_at === null)
            || $type->signature_mode === EmployeeDocumentType::SIGNATURE_NONE
            || ! $this->pdf->real()) {
            return null;
        }

        try {
            $count = $this->pages($item)->count();

            return $this->pdf->render('item-signature', $this->frame($item) + [
                'pagesLine' => $count === 1 ? 'עמוד אחד צורף למסמך זה.' : $count . ' עמודים צורפו למסמך זה.',
                'submittedLine' => $item->submitted_at ? 'הוגש ב-' . Formats::dateTime($item->submitted_at) : null,
            ]);
        } catch (PdfUnavailable) {
            return null;
        }
    }

    private function fillData(EmployeeCaseItem $item): array
    {
        $type = $item->documentType;
        $fields = SubFormFields::normalize($type->fields ?? []);
        $answers = is_array($item->data) ? $item->data : [];
        $rows = [];

        foreach ($fields as $field) {
            $fieldType = $field['type'] ?? 'text';
            if ($fieldType === 'nf-text') {
                $html = SubFormFields::sanitizeHtml((string) ($field['content'] ?? ''));
                if (trim(strip_tags($html)) !== '') {
                    $rows[] = ['type' => 'block', 'html' => $html];
                }

                continue;
            }
            if (! SubFormFields::visible($field, $answers)) {
                continue;
            }
            $value = $answers[$field['id'] ?? ''] ?? null;

            if ($fieldType === 'repeater') {
                $children = array_values(array_filter($field['repeater']['fields'] ?? [], fn ($c) => is_array($c) && ($c['type'] ?? '') !== 'nf-text'));
                $rows[] = [
                    'type' => 'repeater',
                    'label' => (string) ($field['name'] ?? ''),
                    'columns' => array_map(fn (array $c) => (string) ($c['name'] ?? ''), $children),
                    'entries' => array_map(
                        fn ($entry) => array_map(fn (array $c) => self::answer($c, is_array($entry) ? ($entry[$c['id'] ?? ''] ?? null) : null), $children),
                        is_array($value) ? array_values($value) : [],
                    ),
                ];

                continue;
            }

            $rows[] = [
                'type' => 'field',
                'label' => (string) ($field['name'] ?? ''),
                'value' => self::answer($field, $value),
                'ltr' => in_array($fieldType, ['email', 'phone_number', 'number'], true),
            ];
        }

        return $this->frame($item) + ['rows' => $rows];
    }

    private function contractData(EmployeeCaseItem $item): array
    {
        $case = $item->case;
        $type = $case->contractType;
        $values = ContractValues::for($case, $type);
        $spots = collect(ContractValues::spots($type, $values))->groupBy('page');

        $sheets = [];
        foreach (CasePresenter::contractPageRows($type) as $page) {
            if (! $this->storage->exists($page['path'])) {
                continue;
            }
            $sheets[] = [
                'image' => PdfHtml::dataUri($this->storage->get($page['path']), 'image/jpeg'),
                'spots' => ($spots->get($page['number']) ?? collect())->map(fn (array $s) => [
                    'x' => round($s['x'] * 100, 3),
                    'y' => round($s['y'] * 100, 3),
                    'w' => round($s['w'] * 100, 3),
                    'h' => round($s['h'] * 100, 3),
                    'value' => $s['value'],
                    'ltr' => in_array($s['key'], ['id_number', 'start_date', 'today'], true),
                ])->filter(fn (array $s) => $s['value'] !== '')->values()->all(),
            ];
        }

        $source = $type->pdf_path ?? $type->file_path;
        $digest = null;
        if ($source !== null && $this->storage->exists($source)) {
            $digest = hash('sha256', $this->storage->get($source));
        }

        return $this->frame($item) + [
            'sheets' => $sheets,
            'text' => $sheets === [] ? ContractValues::text($type->text_excerpt, $values) : null,
            'contractName' => $type->name,
            'contractFile' => $type->file_name,
            'digest' => $digest,
        ];
    }

    private function pensionData(EmployeeCaseItem $item): array
    {
        $data = is_array($item->data) ? $item->data : [];
        $fund = is_string($data['fund_name'] ?? null) && trim($data['fund_name']) !== '' ? trim($data['fund_name']) : null;
        $manager = null;
        foreach ((array) config('employees.pension.funds', []) as $known) {
            if (is_array($known) && ($known['name'] ?? null) === $fund) {
                $manager = $known['manager'] ?? null;
            }
        }

        return $this->frame($item) + [
            'fundName' => $fund,
            'fundManager' => is_string($manager) ? $manager : null,
            'rows' => array_values(array_filter([
                ['אופן הבחירה', 'בחירת קרן חדשה'],
                ['נבחר ב-', Formats::date($item->submitted_at)],
                ['מועד אחרון להגשה', Formats::date($item->due_date)],
            ], fn (array $row) => $row[1] !== null)),
        ];
    }

    /** What every item document shows: the org, the title, the hire and the signature lines. */
    private function frame(EmployeeCaseItem $item): array
    {
        $case = $item->case;
        $type = $item->documentType;
        $settings = EmployeeSettings::query()->where('workspace_id', $case->workspace_id)->first();
        $signature = null;
        if ($item->signature_path !== null && $this->storage->exists($item->signature_path)) {
            $bytes = $this->storage->get($item->signature_path);
            $signature = str_starts_with($bytes, "\x89PNG") ? PdfHtml::dataUri($bytes, 'image/png') : null;
        }
        $title = implode(' · ', array_filter([(string) $type->index_number, (string) $type->name], fn ($p) => $p !== ''));

        return [
            'title' => $type->kind === EmployeeDocumentType::KIND_PENSION && self::pensionMode($item) === 'choose' ? 'בחירת קופת פנסיה' : $title,
            'orgName' => CasePresenter::orgName($case->workspace, $settings),
            'logo' => $this->logo($settings),
            'kicker' => $title,
            'employeeName' => $case->full_name,
            'idNumber' => $case->id_number,
            'signatureImage' => $signature,
            'signedLine' => $item->signed_at !== null && $signature !== null ? 'נחתם על ידי ' . $case->full_name . ' ב-' . Formats::date($item->signed_at) : null,
            'confirmedLine' => $item->confirmed_at !== null ? 'אושר בקריאה ב-' . Formats::date($item->confirmed_at) : null,
            'consentText' => $item->confirmed_at !== null ? (trim((string) $type->consent_text) ?: null) : null,
            'generated' => Formats::dateTime(now()),
        ];
    }

    private function logo(?EmployeeSettings $settings): ?string
    {
        $path = $settings?->logo_path;
        if (! is_string($path) || ! $this->storage->exists($path)) {
            return null;
        }
        try {
            $bytes = $this->storage->get($path);
            $mime = @getimagesizefromstring($bytes)['mime'] ?? null;

            return in_array($mime, ['image/png', 'image/jpeg', 'image/webp'], true) ? PdfHtml::dataUri($bytes, $mime) : null;
        } catch (Throwable) {
            return null;
        }
    }

    /** One answer as printed. */
    private static function answer(array $field, mixed $value): string
    {
        if ($value === null || $value === '' || $value === []) {
            return '—';
        }

        return match ($field['type'] ?? 'text') {
            'checkbox' => filter_var($value, FILTER_VALIDATE_BOOLEAN) ? '✓ אושר' : 'לא סומן',
            'date' => is_string($value) ? (Formats::date($value) ?? $value) : '—',
            'select' => is_array($value) ? implode(', ', array_map('strval', array_filter($value, 'is_scalar'))) : (string) $value,
            default => is_scalar($value) ? (string) $value : '—',
        };
    }

    private static function pensionMode(EmployeeCaseItem $item): ?string
    {
        $mode = is_array($item->data) ? ($item->data['mode'] ?? null) : null;

        return in_array($mode, ['existing', 'choose'], true) ? $mode : null;
    }

    private static function extension(EmployeeFile $file): string
    {
        $extension = strtolower(pathinfo($file->path, PATHINFO_EXTENSION));

        return preg_match('/^[a-z0-9]{2,5}$/', $extension) ? $extension : 'bin';
    }

    /** Everything the render shows, so a change anywhere makes a new one. */
    private function fingerprint(EmployeeCaseItem $item, Collection $pages): string
    {
        $case = $item->case;

        return substr(hash('sha256', json_encode([
            'v' => 1,
            'item' => [$item->updated_at?->getTimestamp(), $item->state, $item->signature_path, $item->confirmed_at?->getTimestamp()],
            'type' => $item->documentType?->updated_at?->getTimestamp(),
            'case' => $case->updated_at?->getTimestamp(),
            'contract' => $item->documentType?->kind === EmployeeDocumentType::KIND_CONTRACT ? $case->contractType?->updated_at?->getTimestamp() : null,
            'pages' => $pages->map(fn (EmployeeFilePage $p) => [$p->id, $p->file_id, $p->updated_at?->getTimestamp()])->all(),
            'settings' => EmployeeSettings::query()->where('workspace_id', $case->workspace_id)->value('updated_at'),
            'real' => $this->pdf->real(),
        ])), 0, 20);
    }

    private function forgetRenders(EmployeeCase $case, EmployeeCaseItem $item): void
    {
        $prefix = $this->storage->casePrefix($case) . '/renders';
        try {
            foreach ($this->storage->disk()->files($prefix) as $old) {
                if (str_starts_with(basename($old), 'item-' . $item->id . '-')) {
                    $this->storage->delete($old);
                }
            }
        } catch (Throwable) {
            // A stale render is harmless: the next one has a new name.
        }
    }

    private function local(string $bytes): string
    {
        $path = tempnam(sys_get_temp_dir(), 'emp-item-');
        if ($path === false || file_put_contents($path, $bytes) === false) {
            throw new PdfUnavailable('pdf_failed');
        }

        return $path;
    }
}
