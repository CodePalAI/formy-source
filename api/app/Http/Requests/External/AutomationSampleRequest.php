<?php

namespace App\Http\Requests\External;

use App\Models\Forms\Form;
use Illuminate\Foundation\Http\FormRequest;

class AutomationSampleRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'form_id' => ['required', 'integer', 'min:1'],
        ];
    }

    public function form(): Form
    {
        return Form::whereKey((int) $this->validated('form_id'))->firstOrFail();
    }
}
