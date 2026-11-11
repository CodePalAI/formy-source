<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\Forms\PdfTemplate;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;
use App\Service\Forms\FormPdfTemplateOperations;
use App\Service\Forms\FormRevision;
use Illuminate\Http\Request;

class PdfTemplateController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index(Request $request, Workspace $workspace, Form $form, FormPdfTemplateOperations $operations)
    {
        $this->guard($workspace, $form);

        $result = $operations->read($request->user(), $form);
        return response()->json($request->boolean('with_revision') ? $result : $result['templates'])
            ->header('ETag', $result['etag']);
    }

    public function store(Request $request, Workspace $workspace, Form $form, FormPdfTemplateOperations $operations)
    {
        $this->guard($workspace, $form);

        $result = $operations->save($request->user(), $form, FormRevision::fromRequest($request, $form), $request->all());
        return response()->json($result, 201)->header('ETag', $result['etag']);
    }

    public function update(Request $request, Workspace $workspace, Form $form, PdfTemplate $pdfTemplate, FormPdfTemplateOperations $operations)
    {
        $this->guard($workspace, $form);
        abort_unless($pdfTemplate->form_id === $form->id, 404, trans('messages.form.not_found'));

        $result = $operations->save($request->user(), $form, FormRevision::fromRequest($request, $form), $request->all(), $pdfTemplate->id);
        return response()->json($result)->header('ETag', $result['etag']);
    }

    public function destroy(Request $request, Workspace $workspace, Form $form, PdfTemplate $pdfTemplate, FormPdfTemplateOperations $operations)
    {
        $this->guard($workspace, $form);
        abort_unless($pdfTemplate->form_id === $form->id, 404, trans('messages.form.not_found'));

        $result = $operations->delete($request->user(), $form, FormRevision::fromRequest($request, $form), $pdfTemplate->id);
        return response()->json($result)->header('ETag', $result['etag']);
    }

    private function guard(Workspace $workspace, Form $form): void
    {
        abort_unless($form->workspace_id === $workspace->id, 404, trans('messages.form.not_found'));
        $this->authorize('update', $form);
        PlanPolicy::assertCanViewAnalytics($workspace);
    }
}
