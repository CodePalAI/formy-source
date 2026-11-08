<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Workspace;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\EmployeesAccess;
use App\Service\Employees\Files\CaseArchiveBuilder;
use App\Service\Employees\Files\FileResponses;
use App\Service\Employees\Files\ItemPdfBuilder;
use App\Service\Employees\Files\PdfUnavailable;
use App\Service\Employees\Files\SummaryPdfRenderer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Downloads (contract §2.6): an item's document, one page, the whole file as
 * a ZIP with a folder per category, and the summary PDF. Each answers
 * `{url, filename}`, a link valid for a few minutes that saves under the
 * `{index}_{document}_{name}_{id}` name, and each is audited.
 */
class EmployeeDownloadController extends Controller
{
    public function __construct(
        private EmployeeScope $scope,
        private FileResponses $responses,
        private EmployeeAudit $audit,
    ) {
    }

    public function summary(Request $request, Workspace $workspace, string $case, SummaryPdfRenderer $renderer, EmployeesAccess $access): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $model->setRelation('workspace', $workspace);

        try {
            $document = $renderer->store($model, $access->can($user, $workspace, 'files'));
        } catch (PdfUnavailable) {
            return FileResponses::pdfUnavailable();
        }

        $this->audit->record((int) $workspace->id, $model, 'summary.downloaded', [], $user, subjectType: 'case', subjectId: $model->id);

        return response()->json($this->responses->download($document['path'], $document['filename']));
    }

    public function item(Request $request, Workspace $workspace, string $case, string $item, ItemPdfBuilder $builder): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $model->setRelation('workspace', $workspace);
        $entry = $this->scope->item($model, $item);

        try {
            $document = $builder->build($entry);
        } catch (PdfUnavailable) {
            return FileResponses::pdfUnavailable();
        }
        if ($document === null) {
            return response()->json(['message' => trans('employees.docs.item_empty')], 404);
        }

        $this->audit->record((int) $workspace->id, $model, 'item.downloaded', self::itemMeta($entry), $user, subjectType: 'item', subjectId: $entry->id);

        return response()->json($this->responses->download($document['path'], $document['filename']));
    }

    public function page(Request $request, Workspace $workspace, string $case, string $page, ItemPdfBuilder $builder): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $entry = $this->scope->page($model, $page);

        try {
            $document = $builder->pageDocument($entry, $model);
        } catch (PdfUnavailable) {
            return FileResponses::pdfUnavailable();
        }
        if ($document === null) {
            return response()->json(['message' => trans('employees.docs.item_empty')], 404);
        }

        $this->audit->record((int) $workspace->id, $model, 'page.downloaded', [
            'page_number' => (int) $entry->page_number,
            'filed' => $entry->item_id !== null,
        ], $user, subjectType: 'page', subjectId: $entry->id);

        return response()->json($this->responses->download($document['path'], $document['filename']));
    }

    public function archive(Request $request, Workspace $workspace, string $case, CaseArchiveBuilder $builder, EmployeesAccess $access): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $model->setRelation('workspace', $workspace);

        try {
            $archive = $builder->build($model, $access->can($user, $workspace, 'files'));
        } catch (Throwable $exception) {
            Log::warning('Employee archive could not be built', ['exception' => $exception::class, 'case_id' => $model->id]);

            return response()->json(['message' => trans('employees.docs.archive_failed')], 503);
        }

        $this->audit->record((int) $workspace->id, $model, 'archive.downloaded', [
            'documents' => $archive['documents'],
            'skipped' => $archive['skipped'],
        ], $user, subjectType: 'case', subjectId: $model->id);

        return response()->json($this->responses->download($archive['path'], $archive['filename']));
    }

    private static function itemMeta(EmployeeCaseItem $item): array
    {
        return ['document' => $item->documentType?->name, 'index_number' => $item->documentType?->index_number];
    }
}
