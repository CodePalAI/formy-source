<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeePortalLink;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\Files\FileIngestor;
use App\Service\Employees\Files\FileRejected;
use App\Service\Employees\Files\FileResponses;
use App\Service\Employees\Files\PagePresenter;
use App\Service\Employees\Files\SmartFiler;
use App\Service\Employees\PortalLinks;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

/**
 * The hire's files in the portal (contract §2.16, §4): an upload into one
 * item, "everything in one file" for Formy to file, following that file's
 * proposed filing, accepting it, and removing their own upload. The token is
 * the credential; a fix link (scope `item`) writes to its own item only.
 */
class EmployeePortalFileController extends Controller
{
    public function __construct(
        private PortalLinks $links,
        private FileIngestor $ingestor,
        private SmartFiler $filer,
        private PagePresenter $pages,
    ) {
    }

    public function store(Request $request, string $token, string $item): JsonResponse
    {
        $link = $this->links->open($token, $request);
        $entry = $this->links->item($link, $item);
        $request->validate(FileResponses::uploadRules() + [
            'part_key' => ['sometimes', 'nullable', 'string', 'max:40'],
        ]);

        if (! in_array($entry->documentType?->kind, SmartFiler::FILEABLE_KINDS, true)) {
            throw FileResponses::invalid('item_not_fileable', 'file');
        }
        if ($entry->state === EmployeeCaseItem::STATE_APPROVED) {
            throw FileResponses::invalid('item_approved', 'file');
        }

        try {
            $file = $this->ingestor->ingestUpload($link->case, FileResponses::uploaded($request), [
                'intent' => FileIngestor::INTENT_ITEM,
                'item' => $entry,
                'part_key' => $request->input('part_key'),
                'source' => EmployeeFile::SOURCE_HIRE,
                'user' => null,
                'pages' => FileResponses::clientPages($request),
            ]);
        } catch (FileRejected $rejected) {
            return FileResponses::rejected($rejected);
        }

        return response()->json($this->payload($file->refresh()), 201);
    }

    /** "I have everything in one file": `{file}` comes back `processing`; poll `files/{id}`. */
    public function bundle(Request $request, string $token): JsonResponse
    {
        $link = $this->links->open($token, $request);
        self::assertCaseScope($link);
        $request->validate(FileResponses::uploadRules());

        try {
            $file = $this->ingestor->ingestUpload($link->case, FileResponses::uploaded($request), [
                'intent' => FileIngestor::INTENT_BUNDLE,
                'source' => EmployeeFile::SOURCE_HIRE,
                'user' => null,
                'pages' => FileResponses::clientPages($request),
            ]);
        } catch (FileRejected $rejected) {
            return FileResponses::rejected($rejected);
        }

        return response()->json($this->payload($file->refresh()), 201);
    }

    public function show(Request $request, string $token, string $file): JsonResponse
    {
        $link = $this->links->open($token, $request);

        return response()->json($this->payload($this->visibleFile($link, $file)));
    }

    /** The hire takes back their own upload, while nothing it fills is approved. */
    public function destroy(Request $request, string $token, string $file): JsonResponse
    {
        $link = $this->links->open($token, $request);
        $entry = $this->visibleFile($link, $file);

        if ($entry->source !== EmployeeFile::SOURCE_HIRE) {
            throw new HttpResponseException(response()->json(['message' => trans('employees.portal.out_of_scope')], 403));
        }
        if ($this->ingestor->itemsOf($entry)->contains(fn (EmployeeCaseItem $i) => $i->state === EmployeeCaseItem::STATE_APPROVED)) {
            throw FileResponses::invalid('item_approved', 'file');
        }

        $this->ingestor->remove($entry, null);

        return response()->json(['deleted' => true]);
    }

    /** Accepts the proposed filing of "everything in one file" (with corrections) and hands in what it fills. */
    public function confirmBundle(Request $request, string $token, string $file): JsonResponse
    {
        $link = $this->links->open($token, $request);
        self::assertCaseScope($link);
        $entry = $this->visibleFile($link, $file);
        if ($entry->item_id !== null || $entry->source !== EmployeeFile::SOURCE_HIRE) {
            throw FileResponses::invalid('not_bundle', 'file');
        }
        if ($entry->status === EmployeeFile::STATUS_PROCESSING) {
            throw FileResponses::invalid('still_filing', 'file');
        }

        $request->validate([
            'moves' => ['sometimes', 'array', 'max:200'],
            'moves.*.page_id' => ['required', 'integer'],
            'moves.*.item_id' => ['present', 'nullable', 'integer'],
        ]);
        $moves = array_map(fn ($move) => [
            'page_id' => (int) $move['page_id'],
            'item_id' => isset($move['item_id']) && $move['item_id'] !== '' ? (int) $move['item_id'] : null,
        ], array_values((array) $request->input('moves', [])));

        try {
            $this->filer->confirm($entry, $moves, null);
        } catch (InvalidArgumentException) {
            throw FileResponses::invalid('move_invalid', 'moves');
        }

        $link->setRelation('case', $link->case->fresh());

        return response()->json(app(CasePresenter::class)->portal($link));
    }

    /**
     * A file of this link's case the hire may see: under a fix link, only a
     * file uploaded into its item; otherwise any file of the case.
     */
    private function visibleFile(EmployeePortalLink $link, string $id): EmployeeFile
    {
        $file = preg_match('/^[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}$/', $id) === 1
            ? EmployeeFile::query()->where('case_id', $link->case_id)->find(strtolower($id))
            : null;
        if ($file === null) {
            throw new HttpResponseException(response()->json(['message' => 'not_found'], 404));
        }
        if ($link->scope === EmployeePortalLink::SCOPE_ITEM && (int) $file->item_id !== (int) $link->item_id) {
            throw new HttpResponseException(response()->json(['message' => trans('employees.portal.out_of_scope')], 403));
        }
        $file->setRelation('case', $link->case);

        return $file;
    }

    private static function assertCaseScope(EmployeePortalLink $link): void
    {
        if ($link->scope === EmployeePortalLink::SCOPE_ITEM) {
            throw new HttpResponseException(response()->json(['message' => trans('employees.portal.out_of_scope')], 403));
        }
    }

    private function payload(EmployeeFile $file): array
    {
        $pages = EmployeeFilePage::query()->where('file_id', $file->id)->orderBy('page_number')->orderBy('id')->get();

        return [
            'file' => $this->pages->portalFile($file),
            'pages' => $pages->map(fn (EmployeeFilePage $p) => $this->pages->portalPage($p))->values()->all(),
        ];
    }
}
