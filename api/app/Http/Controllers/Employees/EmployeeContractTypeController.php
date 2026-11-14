<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\EmployeeContractTypeRequest;
use App\Models\Employees\EmployeeContractType;
use App\Models\Workspace;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\EmployeeCatalogManager;
use App\Service\Employees\EmployeeScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Contract types (contract §2.12): the role, rate and summary fields a file
 * starts from, and the spots on the contract its values fill. Archived,
 * never deleted. Contract files are BE-docs' EmployeeContractFileController.
 */
class EmployeeContractTypeController extends Controller
{
    public function __construct(
        private EmployeeCatalogManager $catalog,
        private CasePresenter $presenter,
        private EmployeeScope $scope,
    ) {
    }

    public function index(Workspace $workspace): JsonResponse
    {
        return response()->json([
            'data' => $this->catalog->contractTypes($workspace)
                ->map(fn (EmployeeContractType $type) => $this->presenter->contractType($type))
                ->values()->all(),
        ]);
    }

    public function store(EmployeeContractTypeRequest $request, Workspace $workspace): JsonResponse
    {
        $type = $this->catalog->createContractType($workspace, EmployeeScope::user($request), $request->validated());

        return response()->json(['data' => $this->presenter->contractType($type, 0)], 201);
    }

    public function update(EmployeeContractTypeRequest $request, Workspace $workspace, string $contractType): JsonResponse
    {
        $type = $this->scope->contractType($workspace, $contractType);
        $type = $this->catalog->updateContractType($type, EmployeeScope::user($request), $request->validated(), $request->spots());

        return response()->json(['data' => $this->presenter->contractType($type)]);
    }

    public function destroy(Request $request, Workspace $workspace, string $contractType): JsonResponse
    {
        $type = $this->catalog->archiveContractType($this->scope->contractType($workspace, $contractType), EmployeeScope::user($request));

        return response()->json(['data' => $this->presenter->contractType($type)]);
    }
}
