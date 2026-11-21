<?php

namespace App\Http\Requests\Integration;

use Illuminate\Foundation\Http\FormRequest;

class GoogleSheetsPickerRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('manageIntegrations', $this->route('form')) ?? false;
    }

    public function rules(): array
    {
        return [
            'oauth_id' => ['required', 'integer'],
            'spreadsheet_id' => $this->routeIs('open.forms.integrations.google-sheets.picker-selection')
                ? ['required', 'string', 'regex:/^[A-Za-z0-9_-]{1,200}$/D']
                : ['prohibited'],
        ];
    }
}
