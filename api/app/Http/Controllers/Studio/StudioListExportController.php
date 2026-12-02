<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\StudioListExportRequest;
use App\Models\Workspace;
use App\Service\Studio\StudioListExport;
use Illuminate\Http\JsonResponse;

/**
 * "ייצוא רשימה ל-Excel": an answer's forms as a sheet, written at once and
 * handed back as a download link.
 */
class StudioListExportController extends StudioController
{
    public function store(StudioListExportRequest $request, Workspace $workspace, StudioListExport $export): JsonResponse
    {
        return response()->json($export->export($workspace, $this->user($request), $request->validated()), 201);
    }
}
