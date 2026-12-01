<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

/**
 * An answer's forms as an Excel sheet: an answer's turn, or the forms and the
 * query of an answer worked out again without the model, or a query alone.
 */
class StudioListExportRequest extends FormRequest
{
    use StudioValidationNames;

    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        $max = (int) config('studio.exports.max_documents', 2000);

        return [
            'turn_id' => ['nullable', 'string', 'uuid', 'required_without_all:document_ids,query'],
            'document_ids' => ['nullable', 'array', 'max:' . $max, 'required_without_all:turn_id,query'],
            'document_ids.*' => ['string', 'uuid'],
            'query' => ['nullable', 'array', 'required_without_all:turn_id,document_ids'],
            'title_he' => ['nullable', 'string', 'max:300'],
        ];
    }
}
