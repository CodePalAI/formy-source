<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\ParseEmployeeSheetRequest;
use App\Http\Requests\Employees\StoreEmployeeBulkRequest;
use App\Models\Workspace;
use App\Service\Employees\BulkSheetParser;
use App\Service\Employees\EmployeeBulkImport;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\EmployeesAccess;
use Illuminate\Http\JsonResponse;

/**
 * Many hires at once (contract §2.7): read a sheet (or pasted cells) into
 * rows and a column mapping, then create the rows HR confirmed.
 */
class EmployeeBulkCaseController extends Controller
{
    public function parse(ParseEmployeeSheetRequest $request, Workspace $workspace, BulkSheetParser $parser): JsonResponse
    {
        $text = $request->validated('text');

        return response()->json($parser->parse($request->file('file'), is_string($text) ? $text : null, (int) $workspace->id));
    }

    public function store(StoreEmployeeBulkRequest $request, Workspace $workspace, EmployeeBulkImport $import, EmployeesAccess $access): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $send = $request->validated('send');
        abort_if($send !== null && ! $access->can($user, $workspace, 'send'), 403, trans('employees.forbidden'));

        return response()->json($import->store($workspace, $user, $request->validated('rows'), $send, $request->validated('batch')), 201);
    }
}
