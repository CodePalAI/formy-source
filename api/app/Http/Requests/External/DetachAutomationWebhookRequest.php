<?php

namespace App\Http\Requests\External;

use App\Models\Forms\Form;
use Illuminate\Foundation\Http\FormRequest;

class DetachAutomationWebhookRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'form_id' => ['required', 'integer', 'min:1'],
            // Not `PublicWebhookUrlRule`: this matches a value already stored,
            // and a URL that stopped resolving publicly must stay removable.
            'hookUrl' => ['required', 'string', 'max:2048', 'url'],
        ];
    }

    public function form(): Form
    {
        return Form::whereKey((int) $this->validated('form_id'))->firstOrFail();
    }
}
