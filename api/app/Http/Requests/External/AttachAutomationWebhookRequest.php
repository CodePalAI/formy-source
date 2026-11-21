<?php

namespace App\Http\Requests\External;

use App\Models\Forms\Form;
use App\Rules\PublicWebhookUrlRule;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Subscribe a connector's hook URL to a form: what Formy's n8n node and
 * Activepieces piece send when a workflow with their "New Submission" trigger
 * is switched on.
 */
class AttachAutomationWebhookRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            // An integer rather than `exists`: a missing form and a form in
            // somebody else's workspace both answer 404 (`form()` and the
            // policy), so the answer says nothing about which ids exist.
            'form_id' => ['required', 'integer', 'min:1'],
            'hookUrl' => ['required', 'string', 'max:2048', 'url', new PublicWebhookUrlRule()],
            // The workflow that owns the hook, so the integration row can
            // offer "open in n8n" instead of nothing. http(s) only: it is
            // rendered as a link in the form's integrations list.
            'workflow_url' => ['nullable', 'string', 'max:2048', 'url:http,https'],
        ];
    }

    public function form(): Form
    {
        return Form::whereKey((int) $this->validated('form_id'))->firstOrFail();
    }
}
