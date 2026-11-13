<?php

namespace App\Http\Requests\Studio;

/**
 * A Studio request's 422s in the person's words: what a field is called and,
 * for the limits a person can reach, a sentence of its own, never a field's
 * name from the API ("instruction", "rules.0.replace").
 */
trait StudioValidationNames
{
    /** @return array<string, string> */
    public function messages(): array
    {
        return (array) trans('studio.validation.messages');
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return (array) trans('studio.validation.attributes');
    }
}
