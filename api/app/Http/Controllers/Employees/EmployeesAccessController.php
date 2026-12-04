<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Workspace;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\EmployeesAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Whether the caller may open employee onboarding in this workspace, and as
 * which role: the answer the client shows or hides the product by. The
 * `employees.access` middleware has already refused a non-member.
 */
class EmployeesAccessController extends Controller
{
    public function show(Request $request, Workspace $workspace, EmployeesAccess $access): JsonResponse
    {
        $user = EmployeeScope::user($request);

        if (! $access->workspaceEnabled($workspace)) {
            return response()->json(['enabled' => false]);
        }

        return response()->json([
            'enabled' => true,
            'role' => $access->roleFor($user, $workspace),
            'abilities' => $access->abilities($user, $workspace),
            'workspace_id' => $workspace->id,
        ]);
    }
}
