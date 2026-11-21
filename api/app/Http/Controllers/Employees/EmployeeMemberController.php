<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\UpdateEmployeeMemberRequest;
use App\Models\Workspace;
use App\Service\Employees\EmployeeMembers;
use App\Service\Employees\EmployeeScope;
use Illuminate\Http\JsonResponse;

/** Members' product roles (contract §2.13). */
class EmployeeMemberController extends Controller
{
    public function __construct(private EmployeeMembers $members)
    {
    }

    public function index(Workspace $workspace): JsonResponse
    {
        return response()->json(['data' => $this->members->list($workspace)]);
    }

    public function update(UpdateEmployeeMemberRequest $request, Workspace $workspace, string $member): JsonResponse
    {
        abort_unless(ctype_digit($member), 404, trans('employees.not_found'));
        $role = $request->validated('role');

        return response()->json([
            'data' => $this->members->update($workspace, EmployeeScope::user($request), (int) $member, $role !== null ? (string) $role : null),
        ]);
    }
}
