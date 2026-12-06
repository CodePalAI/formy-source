<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ValidatesAiCompletionIds;

class UpdateFormRequest extends UserFormRequest
{
    use ValidatesAiCompletionIds;

    public function authorize(): bool
    {
        $authorized = $this->form !== null
            && $this->user() !== null
            && $this->user()->can('update', $this->form);
        if ($authorized) {
            \App\Service\Forms\FormRevision::fromRequest($this, $this->form);
        }

        return $authorized;
    }

    public function rules(): array
    {
        return array_merge(parent::rules(), $this->aiCompletionRules($this->form?->id));
    }
}
