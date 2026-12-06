<?php

namespace App\Http\Requests\External;

use App\Models\Forms\Form;
use App\Service\Forms\FormPrefillSanitizer;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

class CreateSigningRequestRequest extends FormRequest
{
    /**
     * Ownership is settled here, before `rules()` and `withValidator()` run.
     *
     * `withValidator()` reads `$form->properties` to name unknown keys, and
     * route binding resolves a form by id or slug without any tenancy scoping.
     * Authorising in the controller instead would run that check first and turn
     * the 422 body into an oracle: post a candidate key at a sequential form id
     * and the error names whether it is a field on somebody else's form.
     */
    public function authorize(): bool
    {
        $form = $this->route('form');

        return $form instanceof Form
            && $this->user()?->can('update', $form) === true;
    }

    public function rules(): array
    {
        return [
            'email' => ['required', 'email:filter', 'max:255'],

            // The answers this document opens with. Capped because a caller
            // sending more keys than a form has fields is sending a mapping,
            // not a document.
            'data' => ['nullable', 'array', 'max:200'],
        ];
    }

    /**
     * A key naming no field is rejected rather than dropped.
     *
     * Silently ignoring it is how an automation ends up sending a hundred
     * contracts with an empty package name, and nobody notices until a client
     * signs one. The caller finds out on their first request instead.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            $form = $this->route('form');

            if (! $form instanceof Form) {
                return;
            }

            $unknown = FormPrefillSanitizer::unknownKeys($form, (array) $this->input('data', []));

            if ($unknown !== []) {
                $validator->errors()->add(
                    'data',
                    trans('validation.signing_request_unknown_fields', [
                        'fields' => implode(', ', array_slice($unknown, 0, 5)),
                    ])
                );
            }

            // A known field whose value cannot be carried onto the document is
            // the same failure wearing a different hat: accepted, dropped, and
            // discovered when the contract comes back with the price missing.
            $unusable = FormPrefillSanitizer::unusableKeys($form, (array) $this->input('data', []));

            if ($unusable !== []) {
                $validator->errors()->add(
                    'data',
                    trans('validation.signing_request_unusable_values', [
                        'fields' => implode(', ', array_slice($unusable, 0, 5)),
                    ])
                );
            }
        });
    }
}
