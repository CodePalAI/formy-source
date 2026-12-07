<?php

namespace App\Http\Requests;

class FormSummaryBreakdownRequest extends FormSummaryRequest
{
    public function rules(): array
    {
        return array_merge(parent::rules(), [
            'by' => ['required', 'string', 'max:100'],
        ]);
    }

    public function getBy(): string
    {
        return (string) $this->input('by');
    }
}
