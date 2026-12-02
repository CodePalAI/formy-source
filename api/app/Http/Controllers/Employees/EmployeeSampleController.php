<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Workspace;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\Files\SampleSetLoader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

/**
 * The "דוגמה" set (contract §2.15, §7): six sample contract types and ten
 * sample hires across every status, loaded once and removed in one click.
 */
class EmployeeSampleController extends Controller
{
    public function __construct(private SampleSetLoader $loader)
    {
    }

    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $user = EmployeeScope::user($request);

        try {
            return response()->json($this->loader->load($workspace, $user));
        } catch (Throwable $exception) {
            // Sample rows hold made-up people only, so the exception may be reported whole.
            report($exception);

            return response()->json(['message' => trans('employees.docs.sample_unavailable')], 503);
        }
    }

    public function destroy(Request $request, Workspace $workspace): JsonResponse
    {
        return response()->json($this->loader->remove($workspace, EmployeeScope::user($request)));
    }
}
