<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\RemindEmployeeCasesRequest;
use App\Http\Requests\Employees\SendEmployeeCaseRequest;
use App\Models\Workspace;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\EmployeeSending;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Sending hires their personal link, reminding them, and stopping their
 * links (contract §2.7). The link always comes back, so HR can copy it
 * when a message could not go out.
 */
class EmployeeSendController extends Controller
{
    public function __construct(
        private EmployeeSending $sending,
        private EmployeeScope $scope,
    ) {
    }

    public function send(SendEmployeeCaseRequest $request, Workspace $workspace, string $case): JsonResponse
    {
        $model = $this->scope->case($workspace, $case);
        $model->setRelation('workspace', $workspace);

        return response()->json($this->sending->send($model, EmployeeScope::user($request), (string) $request->validated('channel')));
    }

    public function remind(SendEmployeeCaseRequest $request, Workspace $workspace, string $case): JsonResponse
    {
        $model = $this->scope->case($workspace, $case);
        $model->setRelation('workspace', $workspace);

        return response()->json($this->sending->remind($model, EmployeeScope::user($request), $request->validated('channel'), (bool) $request->validated('force', false)));
    }

    public function remindMany(RemindEmployeeCasesRequest $request, Workspace $workspace): JsonResponse
    {
        return response()->json($this->sending->remindMany(
            $workspace,
            EmployeeScope::user($request),
            array_values(array_unique(array_map('intval', $request->validated('case_ids')))),
            $request->validated('channel'),
            (bool) $request->validated('force', false),
        ));
    }

    public function revoke(Request $request, Workspace $workspace, string $case): JsonResponse
    {
        $count = $this->sending->revoke($this->scope->case($workspace, $case), EmployeeScope::user($request));

        return response()->json(['revoked' => $count]);
    }
}
