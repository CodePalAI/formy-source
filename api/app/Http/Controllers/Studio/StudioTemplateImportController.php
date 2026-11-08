<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\StudioTemplateCropRequest;
use App\Http\Requests\Studio\StudioTemplateImportRequest;
use App\Models\Workspace;
use App\Service\Studio\StudioTemplateImports;
use Illuminate\Http\JsonResponse;

/**
 * A quick template's header and footer taken from a file the organisation
 * already has: read a page of it (`analyze`), then cut out the bands a
 * person confirmed (`crop`) for `header_image_asset_id` and
 * `footer_image_asset_id`. Both ask the engine, and count against the same
 * drawings as the template preview.
 */
class StudioTemplateImportController extends StudioController
{
    public function analyze(StudioTemplateImportRequest $request, Workspace $workspace, StudioTemplateImports $imports): JsonResponse
    {
        return response()->json($this->orUnavailable(fn () => $imports->analyze(
            $workspace,
            $this->user($request),
            $request->file('file'),
            $request->filled('document_id') ? (string) $request->input('document_id') : null,
            $request->filled('source_id') ? (string) $request->input('source_id') : null,
            max(1, (int) ($request->input('page') ?: 1)),
            $this->drawingGuard($request),
        ), trans('studio.template.import.busy')));
    }

    public function crop(StudioTemplateCropRequest $request, Workspace $workspace, StudioTemplateImports $imports): JsonResponse
    {
        return response()->json($this->orUnavailable(fn () => $imports->crop(
            $workspace,
            (string) $request->input('source_id'),
            (int) $request->input('page'),
            is_array($request->input('header')) ? $request->input('header') : null,
            is_array($request->input('footer')) ? $request->input('footer') : null,
            ! $request->boolean('keep_numbers') && $request->boolean('remove', true),
            $this->drawingGuard($request),
        ), trans('studio.template.import.busy')), 201);
    }
}
