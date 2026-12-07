<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\EmployeeDocumentTypeRequest;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Workspace;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\CatalogSeeder;
use App\Service\Employees\EmployeeCatalogManager;
use App\Service\Employees\EmployeeScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The document catalog (contract §2.11). Entries are archived, never
 * deleted, so their index numbers stay reserved.
 */
class EmployeeDocumentTypeController extends Controller
{
    public function __construct(
        private EmployeeCatalogManager $catalog,
        private CasePresenter $presenter,
        private EmployeeScope $scope,
    ) {
    }

    public function index(Workspace $workspace, CatalogSeeder $seeder): JsonResponse
    {
        $seeder->ensure($workspace);

        return response()->json([
            'data' => $this->catalog->documentTypes($workspace)
                ->map(fn (EmployeeDocumentType $type) => $this->presenter->documentType($type))
                ->values()->all(),
        ]);
    }

    public function store(EmployeeDocumentTypeRequest $request, Workspace $workspace): JsonResponse
    {
        $type = $this->catalog->createDocumentType($workspace, EmployeeScope::user($request), $request->validated(), $request->has('fields'), self::rawFields($request));

        return response()->json(['data' => $this->presenter->documentType($type, 0)], 201);
    }

    public function update(EmployeeDocumentTypeRequest $request, Workspace $workspace, string $documentType): JsonResponse
    {
        $type = $this->scope->documentType($workspace, $documentType);
        $type = $this->catalog->updateDocumentType($type, EmployeeScope::user($request), $request->validated(), $request->has('fields'), self::rawFields($request));

        return response()->json(['data' => $this->presenter->documentType($type)]);
    }

    public function destroy(Request $request, Workspace $workspace, string $documentType): JsonResponse
    {
        $type = $this->catalog->archiveDocumentType($this->scope->documentType($workspace, $documentType), EmployeeScope::user($request));

        return response()->json(['data' => $this->presenter->documentType($type)]);
    }

    /** The sub-form as sent: validation keeps only the keys it checks, the normaliser keeps the rest it knows. */
    private static function rawFields(Request $request): ?array
    {
        $fields = $request->input('fields');

        return is_array($fields) ? $fields : null;
    }
}
