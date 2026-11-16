<?php

namespace App\Http\Requests\Studio;

use App\Service\Studio\StudioProfile;
use Illuminate\Foundation\Http\FormRequest;

/**
 * The organisation profile's lists, as its editor sends them: the request
 * bar's example questions, the statutory phrases a change of names keeps,
 * and the names counted whenever they occur. A list sent empty (or null)
 * goes back to the default: the generic examples, phrases found in the
 * library itself, no extra names. The emblem is not here: Formy's staff set
 * it from the admin console.
 */
class UpdateStudioProfileRequest extends FormRequest
{
    public function rules(): array
    {
        $rules = [];
        foreach (StudioProfile::LIMITS as $key => $max) {
            $rules[$key] = ['sometimes', 'nullable', 'array', 'max:' . $max];
            $rules[$key . '.*'] = ['nullable', 'string', 'max:' . StudioProfile::MAX_LENGTH];
        }

        return $rules;
    }

    public function messages(): array
    {
        $messages = [];
        foreach (StudioProfile::LIMITS as $key => $max) {
            $attribute = trans('studio.profile.attributes.' . $key);
            $messages[$key . '.array'] = trans('studio.profile.not_a_list', ['attribute' => $attribute]);
            $messages[$key . '.max'] = trans('studio.profile.too_many', ['attribute' => $attribute, 'max' => $max]);
            $messages[$key . '.*.string'] = trans('studio.profile.not_a_list', ['attribute' => $attribute]);
            $messages[$key . '.*.max'] = trans('studio.profile.too_long', ['attribute' => $attribute, 'max' => StudioProfile::MAX_LENGTH]);
        }

        return $messages;
    }

    /**
     * The lists sent, each trimmed of blank entries; an empty one as null.
     *
     * @return array<string, list<string>|null>
     */
    public function changes(): array
    {
        $changes = [];
        foreach (StudioProfile::EDITABLE as $key) {
            if (! $this->exists($key)) {
                continue;
            }
            $values = array_values(array_filter(
                array_map(static fn ($value) => is_string($value) ? trim($value) : '', (array) ($this->input($key) ?? [])),
                static fn (string $value) => $value !== '',
            ));
            $changes[$key] = $values === [] ? null : $values;
        }

        return $changes;
    }
}
