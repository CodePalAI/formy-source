<?php

namespace App\Http\Controllers\Integrations\External;

use App\Http\Resources\External\FormFieldResource;
use App\Models\Forms\Form;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;
use Illuminate\Support\Str;

/**
 * The mappable fields of a form.
 *
 * A webhook payload keys its answers by field id, and an id is opaque - an
 * author building a scenario against a form they did not design cannot tell
 * `abc123` from `def456` without opening the form editor. The delivered
 * payload carries each field's name alongside its value, but only once a
 * submission exists; this endpoint answers the same question beforehand, which
 * is when a dropdown of fields is actually being drawn.
 */
class FormFieldsController
{
    use AuthorizesRequests;

    public function __invoke(Form $form)
    {
        $this->authorize('view', $form);

        return FormFieldResource::collection(
            collect($form->properties ?? [])
                // Layout blocks - headings, images, page breaks - are `nf-`
                // prefixed and hold no answer. Offering them for mapping
                // produces a field that is always empty.
                ->filter(fn ($property) => is_array($property)
                    && isset($property['type'])
                    && !Str::startsWith($property['type'], 'nf-'))
                ->values()
        );
    }
}
