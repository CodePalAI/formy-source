<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ValidatesAiCompletionIds;
use App\Models\Forms\Form;
use App\Models\Workspace;

class StoreFormRequest extends UserFormRequest
{
    use ValidatesAiCompletionIds;

    public function authorize(): bool
    {
        if ($this->user() === null) {
            return false;
        }

        $workspaceId = filter_var($this->input('workspace_id'), FILTER_VALIDATE_INT, [
            'options' => ['min_range' => 1],
        ]);

        // Let the validator describe malformed identifiers. A well-formed
        // identifier is a resource lookup, so missing and cross-tenant values
        // are both concealed before any form-field validation runs.
        if ($workspaceId === false) {
            return true;
        }

        $workspace = Workspace::find($workspaceId);
        if ($workspace === null) {
            abort(404);
        }

        if ($this->user()->cannot('ownsWorkspace', $workspace)) {
            return false;
        }

        return $this->user()->can('create', [Form::class, $workspace]);
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array
     */
    public function rules()
    {
        return array_merge(parent::rules(), $this->aiCompletionRules(), [
            // Info about database
            'workspace_id' => 'required|exists:workspaces,id',
            'template_source' => 'sometimes|array:contract,slug,ref',
            'template_source.contract' => 'required_with:template_source|in:template-origin-v1',
            'template_source.slug' => 'sometimes|nullable|string|max:160',
            'template_source.ref' => 'sometimes|nullable|string|max:120',
            // The editor keeping an opened form by itself, before any edit.
            'auto_keep' => 'sometimes|boolean',
            // The number the first response receives (running numbers). Not
            // part of the definition: applied once, when the form is created.
            'auto_increment_next' => 'sometimes|nullable|integer|min:1|max:' . \App\Service\Forms\AutoNumber\AutoNumberFormat::NUMBER_MAX,
        ]);
    }
}
