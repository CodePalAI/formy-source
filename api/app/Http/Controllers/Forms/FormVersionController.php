<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use Illuminate\Http\Request;

class FormVersionController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index(Workspace $workspace, Form $form)
    {
        abort_unless($form->workspace_id === $workspace->id, 404, trans('messages.form.not_found'));
        $this->authorize('view', $form);
        PlanPolicy::assertCanViewAnalytics($form->workspace);

        return $form->versions()->with('creator:id,name')->limit(20)->get()
            ->map(fn (FormVersion $v) => [
                'id' => $v->id,
                'created_at' => $v->created_at,
                'creator' => $v->creator?->name,
                'title' => $v->snapshot['title'] ?? null,
                'definition_revision' => $v->definition_revision,
            ]);
    }

    public function restore(Request $request, Workspace $workspace, Form $form, FormVersion $version, FormDefinitionOperations $definitions)
    {
        abort_unless($form->workspace_id === $workspace->id, 404, trans('messages.form.not_found'));
        $this->authorize('update', $form);
        PlanPolicy::assertCanViewAnalytics($form->workspace);

        abort_unless($version->form_id === $form->id, 404, trans('messages.form.not_found'));

        $saved = $definitions->restoreVersion($request->user(), $form, FormRevision::fromRequest($request, $form), $version);

        return response()->json([
            'message' => trans('messages.form.updated'),
            'form' => new FormResource($saved['form']),
            'status' => $saved['status'],
            'definition_revision' => $saved['definition_revision'],
            'etag' => $saved['etag'],
            'plan_strip_warnings' => $saved['warnings'],
        ])->header('ETag', $saved['etag']);
    }
}
