<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\User;
use App\Service\Employees\CaseItems;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeStorage;
use App\Service\Employees\IsraeliId;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use Throwable;

/**
 * Smart filing: proposes where each page of a "everything in one file"
 * upload belongs, reads what each page states, and warns when it does not
 * match the hire.
 *
 * 1. The text rules (TextClassifier) read every page that has text. Always on.
 * 2. A vision model (AiPageReader) reads the page images when it is
 *    available, to decide the pages the text left unsure and to extract the
 *    name, ID number, bank and fund.
 * 3. A page whose best reading reaches `employees.ai.min_confidence` and
 *    names a document this hire uploads is proposed into that station
 *    (`confirmed: false`); every other page stays unfiled for a person.
 *
 * Bundle filing is only ever a proposal: an item is submitted when the hire
 * or HR confirms it. Without AI and without text, pages simply stay unfiled.
 */
class SmartFiler
{
    /** Kinds a filed page completes; a contract or a form is answered on screen. */
    public const FILEABLE_KINDS = [EmployeeDocumentType::KIND_UPLOAD, EmployeeDocumentType::KIND_PENSION];

    /** A text reading at least this sure is not worth a model call to decide (only to extract). */
    private const SURE = 0.8;

    public function __construct(
        private TextClassifier $classifier,
        private AiPageReader $reader,
        private PageImages $images,
        private EmployeeStorage $storage,
        private EmployeeAudit $audit,
        private CaseItems $caseItems,
    ) {
    }

    /**
     * Proposes a station for every page of a bundle and marks it filed.
     * `$useAi` false keeps it to the text reading (the sample set).
     */
    public function fileBundle(EmployeeFile $file, bool $useAi = true): void
    {
        $case = EmployeeCase::query()->findOrFail($file->case_id);
        $items = $this->items($case);
        $pages = EmployeeFilePage::query()->where('file_id', $file->id)->orderBy('page_number')->get();

        $readings = $this->read($case, $items, $pages, decide: true, useAi: $useAi);
        $minimum = (float) config('employees.ai.min_confidence', 0.55);
        $filed = 0;

        foreach ($pages as $page) {
            $reading = $readings[$page->id];
            $target = null;
            $classification = null;

            if ($reading['type'] !== null && $reading['confidence'] >= $minimum) {
                $item = $items->first(fn (EmployeeCaseItem $item) => (int) $item->document_type_id === (int) $reading['type']->id);
                if ($item !== null && self::fileable($item)) {
                    $target = $item;
                    $classification = [
                        'key' => TextClassifier::keyOf($reading['type']),
                        'confidence' => round($reading['confidence'], 2),
                        'source' => $reading['source'],
                    ];
                }
            }

            $page->forceFill([
                'item_id' => $target?->id,
                'part_key' => $target !== null ? self::part($target->documentType, $reading['part']) : null,
                'classification' => $classification,
                'extracted' => $reading['extracted'],
                'warnings' => $reading['warnings'],
                'confirmed_at' => null,
                'confirmed_by' => null,
            ])->save();

            $filed += $target !== null ? 1 : 0;
        }

        $file->forceFill(['status' => EmployeeFile::STATUS_FILED, 'filed_at' => now()])->save();

        $this->audit->record($case->workspace_id, $case, 'file.filed', [
            'pages' => $pages->count(),
            'filed' => $filed,
            'unfiled' => $pages->count() - $filed,
        ], null, EmployeeEvent::ACTOR_SYSTEM, 'file', $file->id);
    }

    /** For an upload declared into an item: what its pages state, and the warnings. The filing stays. */
    public function extract(EmployeeFile $file): void
    {
        $case = EmployeeCase::query()->findOrFail($file->case_id);
        $items = $this->items($case);
        $pages = EmployeeFilePage::query()->where('file_id', $file->id)->orderBy('page_number')->get();

        $readings = $this->read($case, $items, $pages, decide: false);

        foreach ($pages as $page) {
            $page->forceFill([
                'extracted' => $readings[$page->id]['extracted'],
                'warnings' => $readings[$page->id]['warnings'],
            ])->save();
        }
    }

    /**
     * The hire or HR accepts a bundle's proposed filing, with corrections:
     * `moves` put a page into another item (or back to unfiled, `item_id`
     * null). Every page of the file is confirmed, and each item that now
     * holds pages and was still missing (or returned) is submitted.
     *
     * @param  list<array{page_id: int|string, item_id: int|string|null}>  $moves
     * @return Collection<int, EmployeeCaseItem> the items that changed
     */
    public function confirm(EmployeeFile $file, array $moves, ?User $by, ?EmployeeCaseItem $onlyItem = null): Collection
    {
        $case = EmployeeCase::query()->findOrFail($file->case_id);
        $items = $this->items($case)->keyBy('id');
        $pages = EmployeeFilePage::query()->where('file_id', $file->id)->get()->keyBy('id');

        foreach ($moves as $move) {
            $page = $pages->get((int) ($move['page_id'] ?? 0));
            if ($page === null) {
                throw new InvalidArgumentException('page');
            }
            $itemId = $move['item_id'] ?? null;
            $item = $itemId === null || $itemId === '' ? null : $items->get((int) $itemId);
            if ($itemId !== null && $itemId !== '' && ($item === null || ! self::fileable($item))) {
                throw new InvalidArgumentException('item');
            }
            if ($onlyItem !== null && $item !== null && (int) $item->id !== (int) $onlyItem->id) {
                throw new InvalidArgumentException('scope');
            }

            if ((int) $page->item_id !== (int) $item?->id) {
                $page->forceFill([
                    'item_id' => $item?->id,
                    'part_key' => $item !== null ? self::part($item->documentType, null) : null,
                    'classification' => $item !== null
                        ? ['key' => TextClassifier::keyOf($item->documentType), 'confidence' => 1.0, 'source' => EmployeeFilePage::SOURCE_MANUAL]
                        : null,
                ]);
            }
        }

        if ($onlyItem !== null) {
            // A fix link touches its own item only; pages proposed elsewhere stay unfiled.
            foreach ($pages as $page) {
                if ($page->item_id !== null && (int) $page->item_id !== (int) $onlyItem->id) {
                    $page->forceFill(['item_id' => null, 'part_key' => null, 'classification' => null]);
                }
            }
        }

        $changed = collect();
        DB::transaction(function () use ($pages, $by, $items, $file, $case, &$changed) {
            foreach ($pages as $page) {
                $page->forceFill(['confirmed_at' => now(), 'confirmed_by' => $by?->id])->save();
            }

            $touched = $pages->pluck('item_id')->filter()->unique()->map(fn ($id) => $items->get((int) $id))->filter();
            foreach ($touched as $item) {
                if ($item->documentType->kind === EmployeeDocumentType::KIND_PENSION) {
                    $item->forceFill(['data' => array_merge((array) ($item->data ?? []), ['mode' => 'existing'])])->save();
                }
                if (in_array($item->state, [EmployeeCaseItem::STATE_MISSING, EmployeeCaseItem::STATE_REJECTED], true)) {
                    $this->caseItems->submit($item, $by, ['via' => 'bundle']);
                }
                $changed->push($item->refresh()->load('documentType'));
            }

            $this->audit->record($case->workspace_id, $case, 'file.confirmed', [
                'pages' => $pages->count(),
                'filed' => $pages->whereNotNull('item_id')->count(),
                'items' => $touched->count(),
            ], $by, $by === null ? EmployeeEvent::ACTOR_HIRE : EmployeeEvent::ACTOR_USER, 'file', $file->id);
        });

        return $changed;
    }

    /**
     * HR files one page by hand: into an item (submitting it when it was
     * missing), back to unfiled, or set aside as not needed.
     *
     * @return Collection<int, EmployeeCaseItem> the items that changed
     */
    public function move(EmployeeFilePage $page, ?EmployeeCaseItem $item, ?string $partKey, ?bool $ignored, User $by): Collection
    {
        $case = EmployeeCase::query()->findOrFail($page->case_id);
        if ($item !== null && (int) $item->case_id !== (int) $case->id) {
            throw new InvalidArgumentException('item');
        }

        $from = $page->item_id !== null ? EmployeeCaseItem::query()->with('documentType')->find($page->item_id) : null;
        $item?->loadMissing('documentType');

        $page->forceFill([
            'item_id' => $item?->id,
            'part_key' => $item !== null ? self::part($item->documentType, $partKey) : null,
            'classification' => $item !== null
                ? ['key' => TextClassifier::keyOf($item->documentType), 'confidence' => 1.0, 'source' => EmployeeFilePage::SOURCE_MANUAL]
                : null,
            'ignored' => $item !== null ? false : (bool) ($ignored ?? $page->ignored),
            'confirmed_at' => now(),
            'confirmed_by' => $by->id,
        ])->save();

        $this->audit->record($case->workspace_id, $case, 'page.moved', array_filter([
            'from' => $from?->documentType?->index_number,
            'to' => $item?->documentType?->index_number,
            'ignored' => $page->ignored ?: null,
        ], fn ($v) => $v !== null), $by, EmployeeEvent::ACTOR_USER, 'page', $page->id);

        $changed = collect();
        if ($item !== null) {
            if ($item->state === EmployeeCaseItem::STATE_MISSING) {
                if ($item->documentType->kind === EmployeeDocumentType::KIND_PENSION) {
                    $item->forceFill(['data' => array_merge((array) ($item->data ?? []), ['mode' => 'existing'])])->save();
                }
                $this->caseItems->submit($item, $by, ['via' => 'filing']);
            }
            $changed->push($item->refresh()->load('documentType'));
        }
        if ($from !== null && (int) $from->id !== (int) $item?->id) {
            $changed->push($from->refresh()->load('documentType'));
        }

        return $changed;
    }

    public static function fileable(EmployeeCaseItem $item): bool
    {
        return in_array($item->documentType?->kind, self::FILEABLE_KINDS, true)
            && $item->state !== EmployeeCaseItem::STATE_APPROVED;
    }

    /** @return Collection<int, EmployeeCaseItem> */
    private function items(EmployeeCase $case): Collection
    {
        return EmployeeCaseItem::query()->where('case_id', $case->id)->with('documentType')->get()
            ->each(fn (EmployeeCaseItem $item) => $item->setRelation('case', $case));
    }

    /**
     * Readings per page id: the document (or null), how sure, from which
     * source, the part, the facts and the warnings.
     *
     * @param  Collection<int, EmployeeCaseItem>  $items
     * @param  Collection<int, EmployeeFilePage>  $pages
     * @return array<int, array{type: ?EmployeeDocumentType, confidence: float, source: string, part: ?string, extracted: array, warnings: list<string>}>
     */
    private function read(EmployeeCase $case, Collection $items, Collection $pages, bool $decide, bool $useAi = true): array
    {
        $types = $items->pluck('documentType')->filter()->unique('id')->values();
        $readings = [];

        foreach ($pages as $page) {
            $text = (string) $page->text;
            $guess = $decide ? $this->classifier->classify($text, $types) : null;
            $readings[$page->id] = [
                'type' => $guess['type'] ?? null,
                'confidence' => (float) ($guess['confidence'] ?? 0.0),
                'source' => EmployeeFilePage::SOURCE_TEXT,
                'part' => $guess['part_key'] ?? null,
                'extracted' => $this->classifier->facts($text),
                'has_text' => mb_strlen(trim($text)) >= 4,
                'ai' => null,
            ];
        }

        $aiAvailable = $useAi && $this->reader->available();
        if ($aiAvailable) {
            $this->readWithAi($case, $types, $pages, $readings);
        }

        $out = [];
        foreach ($pages as $page) {
            $reading = $readings[$page->id];
            $out[$page->id] = [
                'type' => $reading['type'],
                'confidence' => $reading['confidence'],
                'source' => $reading['source'],
                'part' => $reading['part'],
                'extracted' => $reading['extracted'],
                'warnings' => self::warnings($case, $reading['extracted'], ! $reading['has_text'] && ($page->image_path === null || ($aiAvailable && $reading['ai'] === null))),
            ];
        }

        return $out;
    }

    /**
     * @param  Collection<int, EmployeeDocumentType>  $types
     * @param  Collection<int, EmployeeFilePage>  $pages
     */
    private function readWithAi(EmployeeCase $case, Collection $types, Collection $pages, array &$readings): void
    {
        $maxPx = 1600;
        $images = [];
        foreach ($pages as $page) {
            if ($page->image_path === null) {
                continue;
            }
            try {
                $jpeg = $this->images->fit($this->storage->get($page->image_path), $maxPx);
            } catch (Throwable) {
                $jpeg = null;
            }
            if ($jpeg !== null) {
                $images[$page->id] = $jpeg;
            }
        }
        if ($images === []) {
            return;
        }

        $documents = [];
        foreach ($types as $type) {
            $documents[TextClassifier::keyOf($type)] = (string) $type->name;
        }

        try {
            $answers = $this->reader->read($images, $documents, (int) $case->workspace_id);
        } catch (Throwable $exception) {
            Log::warning('Employee smart filing could not use AI', ['exception' => $exception::class, 'case_id' => $case->id]);

            return;
        }
        if ($answers === null) {
            return;
        }

        $byKey = $types->keyBy(fn (EmployeeDocumentType $type) => TextClassifier::keyOf($type));
        foreach ($answers as $pageId => $answer) {
            if (! isset($readings[$pageId])) {
                continue;
            }
            $reading = &$readings[$pageId];
            $reading['ai'] = $answer;

            $type = $byKey->get($answer['document_key'] ?? '');
            $confidence = (float) ($answer['confidence'] ?? 0);
            if ($type !== null) {
                $agrees = $reading['type'] !== null && (int) $reading['type']->id === (int) $type->id;
                // The model decides a page the text left unsure; a sure text reading stands.
                $overrules = $reading['type'] === null || ($reading['confidence'] < self::SURE && $confidence >= $reading['confidence']);
                if ($agrees || $overrules) {
                    $reading['type'] = $type;
                    $reading['confidence'] = $agrees ? max($confidence, $reading['confidence']) : $confidence;
                    $reading['source'] = EmployeeFilePage::SOURCE_AI;
                    $reading['part'] = $answer['part'] ?? $reading['part'];
                }
            }

            $extracted = (array) ($answer['extracted'] ?? []);
            if (isset($extracted['id_number'])) {
                $normalized = IsraeliId::normalize($extracted['id_number']);
                $extracted['id_number'] = $normalized ?? $extracted['id_number'];
            }
            // A number the text states next to its label, with a valid check digit, wins over a reading of the image.
            $reading['extracted'] = array_merge($extracted, $reading['extracted']);
            unset($reading);
        }
    }

    /**
     * What a page's facts contradict in the case: `id_mismatch`, `name_mismatch`, and `unreadable` when asked.
     *
     * @return list<string>
     */
    public static function warnings(EmployeeCase $case, array $extracted, bool $unreadable = false): array
    {
        $warnings = [];

        $id = $extracted['id_number'] ?? null;
        if (is_string($id) && $id !== '' && $case->id_number) {
            $normalized = IsraeliId::normalize($id);
            if ($normalized !== null && $normalized !== IsraeliId::normalize((string) $case->id_number)) {
                $warnings[] = 'id_mismatch';
            }
        }

        $name = $extracted['full_name'] ?? null;
        if (is_string($name) && trim($name) !== '' && $case->full_name) {
            $theirs = self::tokens($name);
            $ours = self::tokens((string) $case->full_name);
            if ($theirs !== [] && $ours !== [] && array_intersect($theirs, $ours) === []) {
                $warnings[] = 'name_mismatch';
            }
        }

        if ($unreadable) {
            $warnings[] = 'unreadable';
        }

        return $warnings;
    }

    /** @return list<string> */
    private static function tokens(string $name): array
    {
        $name = TextClassifier::normalize($name);
        $name = preg_replace('/[^\p{L}\s]+/u', ' ', $name) ?? '';

        return array_values(array_filter(preg_split('/\s+/u', $name) ?: [], fn ($t) => mb_strlen($t) >= 2));
    }

    private static function part(EmployeeDocumentType $type, ?string $part): ?string
    {
        $parts = collect($type->parts ?? [])->pluck('key')->filter()->map(fn ($k) => (string) $k)->values()->all();
        if ($part !== null && in_array($part, $parts, true)) {
            return $part;
        }

        return count($parts) === 1 ? $parts[0] : null;
    }
}
