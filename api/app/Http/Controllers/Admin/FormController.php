<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use Illuminate\Http\Request;

class FormController extends Controller
{
    /**
     * Every form the user can actually see in their dashboard: forms they
     * created plus forms living in any workspace they belong to. Support
     * operators need this to answer "where is my form?" without having to
     * impersonate the user first. Trashed forms stay out — they have their
     * own panel with the restore action.
     */
    public function getForms(User $user)
    {
        $workspaceIds = $user->workspaces()->pluck('workspaces.id');

        $forms = Form::query()
            ->with(['creator:id,email', 'workspace:id,name'])
            ->withCount('submissions')
            ->where(function ($query) use ($user, $workspaceIds) {
                $query->where('creator_id', $user->id);

                if ($workspaceIds->isNotEmpty()) {
                    $query->orWhereIn('workspace_id', $workspaceIds);
                }
            })
            ->latest('id')
            ->get()
            ->map(function ($form) {
                return [
                    'id' => $form->id,
                    'definition_revision' => $form->definition_revision,
                    'etag' => $form->definitionEtag(),
                    'slug' => $form->slug,
                    'title' => $form->title,
                    'visibility' => $form->visibility,
                    'workspace' => $form->workspace?->name,
                    'created_by' => $form->creator?->email,
                    'submissions_count' => (int) $form->submissions_count,
                    'created_at' => $form->created_at?->format('Y-m-d'),
                ];
            })
            ->values();

        return $this->success(['forms' => $forms]);
    }

    public function getDeletedForms(User $user)
    {
        $deletedForms = $user->forms()->with('creator')->onlyTrashed()->get()->map(function ($form) {
            return  [
                "id" => $form->id,
                'definition_revision' => $form->definition_revision,
                'etag' => $form->definitionEtag(),
                "slug" => $form->slug,
                "title" => $form->title,
                "created_by" => $form->creator->email,
                "deleted_at" => $form->deleted_at->format('Y-m-d'),
            ];
        });
        return $this->success(['forms' =>  $deletedForms]);
    }

    public function restoreDeletedForm(Request $request, string $slug, FormDefinitionOperations $definitions)
    {
        $form = Form::onlyTrashed()->whereSlug($slug)->firstOrFail();
        $this->authorize('restoreAsModerator', $form);
        $definitions->locked(
            $request->user(), $form, FormRevision::fromRequest($request, $form),
            fn (Form $locked) => $locked->restore(), 'restoreAsModerator',
        );

        AdminController::log('Restore deleted form', [
            'form_id' => $form->id,
        ]);

        return $this->success([
            'message' => trans('messages.form.restored'),
            'definition_revision' => $form->definition_revision,
            'etag' => $form->definitionEtag(),
        ])->header('ETag', $form->definitionEtag());
    }
}
