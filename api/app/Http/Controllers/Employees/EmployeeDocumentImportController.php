<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Workspace;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\Files\DocumentImporter;
use App\Service\Employees\Files\FileResponses;
use App\Service\Employees\Files\ImportUnavailable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The organisation's own form file (PDF, Word or a photo) read into a
 * document type's sub-form fields (contract §2.11, §6), through the same
 * reader as "ייבוא מסמכים". `GET` polls until the fields are in.
 */
class EmployeeDocumentImportController extends Controller
{
    public function __construct(
        private EmployeeScope $scope,
        private DocumentImporter $importer,
    ) {
    }

    public function store(Request $request, Workspace $workspace, string $documentType, EmployeeAudit $audit): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $type = $this->scope->documentType($workspace, $documentType);
        $request->validate([
            'file' => ['required', 'file', 'mimes:' . implode(',', DocumentImporter::EXTENSIONS), 'max:' . DocumentImporter::MAX_KB],
        ]);

        if ($type->kind !== EmployeeDocumentType::KIND_FILL) {
            throw FileResponses::invalid('import_fill_only', 'file');
        }
        if ($type->archived_at !== null) {
            throw FileResponses::invalid('import_archived', 'file');
        }

        try {
            $status = $this->importer->start($type, FileResponses::uploaded($request), $user, $workspace, $request->ip());
        } catch (ImportUnavailable) {
            $message = trans('employees.docs.import_unavailable');

            return response()->json(['message' => $message, 'errors' => ['file' => [$message]]], 422);
        }

        $audit->record((int) $workspace->id, null, 'document_type.updated', [
            'name' => $type->name,
            'fields' => ['import'],
        ], $user, subjectType: 'document_type', subjectId: $type->id);

        return response()->json($status);
    }

    public function show(Request $request, Workspace $workspace, string $documentType): JsonResponse
    {
        return response()->json($this->importer->status($this->scope->documentType($workspace, $documentType)));
    }
}
