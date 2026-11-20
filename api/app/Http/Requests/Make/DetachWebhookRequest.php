<?php

namespace App\Http\Requests\Make;

use App\Models\Forms\Form;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class DetachWebhookRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'form_id' => [
                'required',
                Rule::exists(Form::getModel()->getTable(), 'id'),
            ],
            // Deliberately not `PublicWebhookUrlRule`: this matches a value
            // already stored. A URL that has since stopped resolving publicly
            // must still be removable, or the row is stranded.
            'hookUrl' => ['required', 'url'],
        ];
    }

    public function form(): Form
    {
        return Form::where('id', $this->input('form_id'))->firstOrFail();
    }
}
