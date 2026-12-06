<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Workspace;
use App\Service\Employees\EmployeesOverview;
use Illuminate\Http\JsonResponse;

/** The console's home: counts, what needs attention, setup progress, filters. */
class EmployeesOverviewController extends Controller
{
    public function show(Workspace $workspace, EmployeesOverview $overview): JsonResponse
    {
        return response()->json($overview->build($workspace));
    }
}
