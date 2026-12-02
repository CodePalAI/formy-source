<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Forms\Import\FormImportService;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Http\Request;

class FormImportController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function store(Request $request, FormImportService $importer, FormDefinitionOperations $definitions)
    {
        $data = $request->validate([
            'workspace_id' => 'required|exists:workspaces,id',
            'provider' => 'required|in:' . implode(',', FormImportService::PROVIDERS),
            'payload' => 'required|array',
        ]);

        $workspace = Workspace::findOrFail($data['workspace_id']);
        $this->authorize('ownsWorkspace', $workspace);
        $this->authorize('create', [Form::class, $workspace]);

        $imported = $importer->import($data['provider'], $data['payload']);

        $saved = $definitions->create($request->user(), $workspace, [
            'title' => $imported['title'],
            'visibility' => 'draft',
            'properties' => $imported['properties'],
        ]);
        app(\App\Service\Forms\DefaultOwnerNotification::class)->attach($saved['form'], $request->user());

        return response()->json([
            'message' => trans('messages.form.created'),
            'form' => new FormResource($saved['form']),
            'definition_revision' => $saved['definition_revision'],
            'etag' => $saved['etag'],
            'plan_strip_warnings' => $saved['warnings'],
        ])->header('ETag', $saved['etag']);
    }
}
