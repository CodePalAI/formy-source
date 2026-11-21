<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\UpdateEmployeeSettingsRequest;
use App\Http\Requests\Employees\UploadEmployeeLogoRequest;
use App\Models\Workspace;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\EmployeeSettingsManager;
use Illuminate\Http\JsonResponse;

/** The product's settings (contract §2.10). The first read seeds the catalog. */
class EmployeeSettingsController extends Controller
{
    public function __construct(private EmployeeSettingsManager $settings)
    {
    }

    public function show(Workspace $workspace): JsonResponse
    {
        return response()->json($this->settings->show($workspace));
    }

    public function update(UpdateEmployeeSettingsRequest $request, Workspace $workspace): JsonResponse
    {
        return response()->json($this->settings->update($workspace, EmployeeScope::user($request), $request->validated()));
    }

    public function logo(UploadEmployeeLogoRequest $request, Workspace $workspace): JsonResponse
    {
        return response()->json($this->settings->storeLogo($workspace, EmployeeScope::user($request), $request->file('logo')));
    }
}
