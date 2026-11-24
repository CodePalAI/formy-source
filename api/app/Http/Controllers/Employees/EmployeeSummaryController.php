<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Workspace;
use App\Service\Employees\CaseSummary;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\EmployeesAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The one-page summary of a hire's file (contract §2.9). Contact and bank
 * details only for a member with the `files` ability.
 */
class EmployeeSummaryController extends Controller
{
    public function show(Request $request, Workspace $workspace, string $case, EmployeeScope $scope, EmployeesAccess $access, CaseSummary $summary, EmployeeAudit $audit): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $model = $scope->case($workspace, $case);
        $model->setRelation('workspace', $workspace);

        $data = $summary->build($model, $access->can($user, $workspace, 'files'));
        $audit->record((int) $workspace->id, $model, 'summary.viewed', [], $user, subjectType: 'case', subjectId: $model->id);

        return response()->json($data);
    }
}
