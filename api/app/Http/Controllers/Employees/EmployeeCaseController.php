<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\EmployeeCaseIndexRequest;
use App\Http\Requests\Employees\EmployeeCaseRequest;
use App\Models\Employees\EmployeeCase;
use App\Models\Workspace;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeCases;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\EmployeeSending;
use App\Service\Employees\EmployeesAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * The register of hires' files and each file itself (contract §2.4, §2.5,
 * §2.7). A member without the `files` ability sees no contact details,
 * answers or documents.
 */
class EmployeeCaseController extends Controller
{
    public const PER_PAGE = 50;

    public function __construct(
        private EmployeeCases $cases,
        private CasePresenter $presenter,
        private EmployeeScope $scope,
        private EmployeesAccess $access,
    ) {
    }

    public function index(EmployeeCaseIndexRequest $request, Workspace $workspace): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $abilities = $this->access->abilities($user, $workspace);
        $filters = $request->validated();

        $page = CasePresenter::withRowRelations($this->cases->query($workspace, $filters))
            ->paginate((int) ($filters['per_page'] ?? self::PER_PAGE));

        return response()->json([
            'data' => $this->presenter->rows($page->items(), $abilities['files'], (int) $workspace->id),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    public function show(Request $request, Workspace $workspace, string $case, EmployeeAudit $audit): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->scope->case($workspace, $case);
        $abilities = $this->access->abilities($user, $workspace);

        // Opening a file with its documents is logged, once per member per file every 10 minutes.
        if ($abilities['files'] && Cache::add('employees.case_viewed:' . $user->id . ':' . $model->id, 1, 600)) {
            $audit->record((int) $workspace->id, $model, 'case.viewed', [], $user, subjectType: 'case', subjectId: $model->id);
        }

        return response()->json($this->presenter->detail($this->fresh($model), $user, $abilities));
    }

    public function store(EmployeeCaseRequest $request, Workspace $workspace, EmployeeSending $sending): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $channel = $request->validated('send');
        abort_if($channel !== null && ! $this->access->can($user, $workspace, 'send'), 403, trans('employees.forbidden'));

        $case = $this->cases->create($workspace, $user, $request->caseData());
        $send = $channel !== null ? $sending->send($case, $user, $channel) : null;

        return response()->json([
            'case' => $this->presenter->detail($this->fresh($case), $user),
        ] + ($send !== null ? ['send' => $send] : []), 201);
    }

    public function update(EmployeeCaseRequest $request, Workspace $workspace, string $case): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $this->cases->update($this->scope->case($workspace, $case), $user, $request->caseData());

        return response()->json(['case' => $this->presenter->detail($this->fresh($model), $user)]);
    }

    public function destroy(Request $request, Workspace $workspace, string $case): JsonResponse
    {
        $this->cases->archive($this->scope->case($workspace, $case), EmployeeScope::user($request));

        return response()->json(['archived' => true]);
    }

    private function fresh(EmployeeCase $case): EmployeeCase
    {
        return CasePresenter::withRowRelations(EmployeeCase::query()->whereKey($case->id))->with('workspace')->firstOrFail();
    }
}
