<?php

namespace App\Http\Resources\External;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One mappable field of a form, as an automation platform needs to see it.
 *
 * `value` and `label` are duplicated from `id` and `name` on purpose: Make's
 * remote-procedure dropdowns consume `{label, value}` verbatim, and a platform
 * that has to remap keys in its own definition is one schema change away from
 * showing blank options. The remaining keys are what an author needs to decide
 * whether a field is safe to rely on - a hidden or optional field is often
 * simply absent from a delivery.
 */
class FormFieldResource extends JsonResource
{
    public function toArray($request)
    {
        $field = (array) $this->resource;

        return [
            'value' => $field['id'] ?? null,
            'label' => $field['name'] ?? ($field['id'] ?? ''),
            'id' => $field['id'] ?? null,
            'name' => $field['name'] ?? null,
            'type' => $field['type'] ?? null,
            'required' => (bool) ($field['required'] ?? false),
            'hidden' => (bool) ($field['hidden'] ?? false),
        ];
    }
}
