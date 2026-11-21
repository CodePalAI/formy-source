<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Workspace;
use App\Service\Employees\CaseItems;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\Files\FileIngestor;
use App\Service\Employees\Files\FileRejected;
use App\Service\Employees\Files\FileResponses;
use App\Service\Employees\Files\ItemPdfBuilder;
use App\Service\Employees\Files\PagePresenter;
use App\Service\Employees\Files\PdfUnavailable;
use App\Service\Employees\Files\SmartFiler;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

/**
 * HR working in a hire's file (contract §2.6, §4): view an item's document,
 * upload on the hire's behalf or a combined scan for smart filing, follow a
 * bundle's filing, accept it, move a page by hand, and remove an upload.
 */
class EmployeeFileController extends Controller
{
    public function __construct(
        private EmployeeScope $scope,
        private FileIngestor $ingestor,
        private SmartFiler $filer,
        private PagePresenter $pages,
        private FileResponses $responses,
        private EmployeeAudit $audit,
    ) {
    }

    /** `{url, name, mime}`: the item's document, assembled on demand, to open in the browser. */
    public function viewItem(Request $request, Workspace $workspace, string $case, string $item, ItemPdfBuilder $builder): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $model->setRelation('workspace', $workspace);
        $entry = $this->scope->item($model, $item);
        $entry->setRelation('case', $model);

        try {
            $document = $builder->build($entry);
        } catch (PdfUnavailable) {
            return FileResponses::pdfUnavailable();
        }
        if ($document === null) {
            return response()->json(['message' => trans('employees.docs.item_empty')], 404);
        }

        $this->audit->record((int) $workspace->id, $model, 'item.viewed', self::itemMeta($entry), $user, subjectType: 'item', subjectId: $entry->id);

        return response()->json([
            'url' => $this->responses->inline($document['path']),
            'name' => $document['filename'],
            'mime' => $document['mime'],
        ]);
    }

    /**
     * HR's upload: into one item (`intent=item`, optionally handing it in with
     * `submit`), or a combined scan for Formy to split and file (`intent=bundle`).
     */
    public function store(Request $request, Workspace $workspace, string $case, CaseItems $caseItems): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $request->validate(FileResponses::uploadRules() + [
            'intent' => ['sometimes', 'nullable', Rule::in([FileIngestor::INTENT_ITEM, FileIngestor::INTENT_BUNDLE])],
            'item_id' => ['required_unless:intent,' . FileIngestor::INTENT_BUNDLE, 'nullable', 'integer'],
            'part_key' => ['sometimes', 'nullable', 'string', 'max:40'],
            'submit' => ['sometimes', 'boolean'],
        ]);
        $intent = $request->input('intent') === FileIngestor::INTENT_BUNDLE ? FileIngestor::INTENT_BUNDLE : FileIngestor::INTENT_ITEM;

        $item = null;
        if ($intent === FileIngestor::INTENT_ITEM) {
            $item = $this->scope->item($model, (string) $request->input('item_id'));
            $item->setRelation('case', $model);
            self::assertFileable($item);
        }

        try {
            $file = $this->ingestor->ingestUpload($model, FileResponses::uploaded($request), [
                'intent' => $intent,
                'item' => $item,
                'part_key' => $request->input('part_key'),
                'source' => EmployeeFile::SOURCE_HR,
                'user' => $user,
                'pages' => FileResponses::clientPages($request),
            ]);
        } catch (FileRejected $rejected) {
            return FileResponses::rejected($rejected);
        }

        if ($item !== null && $request->boolean('submit')
            && in_array($item->state, [EmployeeCaseItem::STATE_MISSING, EmployeeCaseItem::STATE_REJECTED], true)) {
            $item->refresh()->load('documentType')->setRelation('case', $model);
            if ($item->documentType->kind === EmployeeDocumentType::KIND_PENSION) {
                $item->forceFill(['data' => ['mode' => 'existing']])->save();
            }
            $caseItems->submit($item, $user, ['via' => 'hr_upload']);
        }

        $out = $this->filePayload($file->refresh());
        if ($item !== null) {
            $fresh = $this->responses->freshCase($model);
            $out['item'] = $this->responses->item($fresh, $item);
            $out['case'] = $this->responses->row($fresh);
        }

        return response()->json($out, 201);
    }

    /** `{file, pages}`: polled while a bundle is being filed. */
    public function show(Request $request, Workspace $workspace, string $case, string $file): JsonResponse
    {
        $model = $this->scope->case($workspace, $case);

        return response()->json($this->filePayload($this->scope->file($model, $file)));
    }

    public function destroy(Request $request, Workspace $workspace, string $case, string $file): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $entry = $this->scope->file($model, $file);

        if ($this->ingestor->itemsOf($entry)->contains(fn (EmployeeCaseItem $i) => $i->state === EmployeeCaseItem::STATE_APPROVED)) {
            throw FileResponses::invalid('item_approved', 'file');
        }

        $items = $this->ingestor->remove($entry, $user);
        $fresh = $this->responses->freshCase($model);

        return response()->json([
            'deleted' => true,
            'items_changed' => $items->map(fn (EmployeeCaseItem $i) => $this->responses->item($fresh, $i))->values()->all(),
            'case' => $this->responses->row($fresh),
        ]);
    }

    /** Accepts a bundle's proposed filing (with `moves` as corrections) and hands in the items it fills. */
    public function confirm(Request $request, Workspace $workspace, string $case, string $file): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $entry = $this->scope->file($model, $file);
        $moves = self::moves($request);

        if ($entry->status === EmployeeFile::STATUS_PROCESSING) {
            throw FileResponses::invalid('still_filing', 'file');
        }

        try {
            $changed = $this->filer->confirm($entry, $moves, $user);
        } catch (InvalidArgumentException) {
            throw FileResponses::invalid('move_invalid', 'moves');
        }

        return response()->json($this->filePayload($entry->refresh()) + $this->changedPayload($model, $changed));
    }

    /** HR files one page by hand: `{item_id|null, part_key?, ignored?}`. */
    public function movePage(Request $request, Workspace $workspace, string $case, string $page): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $entry = $this->scope->page($model, $page);
        $request->validate([
            'item_id' => ['sometimes', 'nullable', 'integer'],
            'part_key' => ['sometimes', 'nullable', 'string', 'max:40'],
            'ignored' => ['sometimes', 'boolean'],
        ]);

        $target = null;
        if ($request->filled('item_id')) {
            $target = $this->scope->item($model, (string) $request->input('item_id'));
            $target->setRelation('case', $model);
            self::assertFileable($target);
        }
        $from = $entry->item_id !== null ? EmployeeCaseItem::query()->where('case_id', $model->id)->find($entry->item_id) : null;
        if ($from?->state === EmployeeCaseItem::STATE_APPROVED && (int) $from->id !== (int) $target?->id) {
            throw FileResponses::invalid('item_approved', 'item_id');
        }

        try {
            $changed = $this->filer->move($entry, $target, $request->input('part_key'), $request->has('ignored') ? $request->boolean('ignored') : null, $user);
        } catch (InvalidArgumentException) {
            throw FileResponses::invalid('move_invalid', 'item_id');
        }

        $out = ['page' => $this->pages->page($entry->refresh())] + $this->changedPayload($model, $changed);
        if ($target !== null) {
            $out['item'] = collect($out['items_changed'])->firstWhere('id', $target->id);
        }

        return response()->json($out);
    }

    private function filePayload(EmployeeFile $file): array
    {
        $pages = EmployeeFilePage::query()->where('file_id', $file->id)->orderBy('page_number')->orderBy('id')->get();

        return ['file' => $this->pages->file($file), 'pages' => $this->pages->pages($pages)];
    }

    /** @param Collection<int, EmployeeCaseItem> $changed */
    private function changedPayload($case, Collection $changed): array
    {
        $fresh = $this->responses->freshCase($case);

        return [
            'items_changed' => $changed->unique('id')->map(fn (EmployeeCaseItem $i) => $this->responses->item($fresh, $i))->values()->all(),
            'case' => $this->responses->row($fresh),
        ];
    }

    /** @return list<array{page_id: int, item_id: ?int}> */
    private static function moves(Request $request): array
    {
        $request->validate([
            'moves' => ['sometimes', 'array', 'max:200'],
            'moves.*.page_id' => ['required', 'integer'],
            'moves.*.item_id' => ['present', 'nullable', 'integer'],
        ]);

        return array_map(fn ($move) => [
            'page_id' => (int) $move['page_id'],
            'item_id' => isset($move['item_id']) && $move['item_id'] !== '' ? (int) $move['item_id'] : null,
        ], array_values((array) $request->input('moves', [])));
    }

    private static function assertFileable(EmployeeCaseItem $item): void
    {
        $item->loadMissing('documentType');
        if (! in_array($item->documentType?->kind, SmartFiler::FILEABLE_KINDS, true)) {
            throw FileResponses::invalid('item_not_fileable', 'item_id');
        }
        if ($item->state === EmployeeCaseItem::STATE_APPROVED) {
            throw FileResponses::invalid('item_approved', 'item_id');
        }
    }

    private static function itemMeta(EmployeeCaseItem $item): array
    {
        return ['document' => $item->documentType?->name, 'index_number' => $item->documentType?->index_number];
    }
}
