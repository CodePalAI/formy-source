<?php

use App\Rules\PropertyValidators\PropertyFieldLabel;
use App\Rules\PropertyValidators\TypePropertyValidator;
use Illuminate\Support\Arr;

/**
 * Property validation errors are shown verbatim in the author-facing save-error
 * modal, so every key a validator can name needs a human label. A new option
 * added to TYPE_RULES without one silently reintroduces the raw-key phrasing
 * ("השדה display_template הוא שדה חובה") this catalogue exists to remove.
 *
 * The catalogue files are read directly rather than through `trans()`: the test
 * environment runs in `en` with `en` as its fallback, so `trans($key, [], 'he')`
 * happily returns the English string for a key Hebrew is missing — which is
 * exactly the gap this test exists to find.
 */
function propertyLabelCatalogue(string $locale): array
{
    return require __DIR__ . "/../../../resources/lang/{$locale}/validation.php";
}

function validatedPropertyKeys(): array
{
    $reflection = new ReflectionClass(TypePropertyValidator::class);

    return collect($reflection->getConstant('TYPE_RULES'))
        ->flatMap(fn (array $rules) => array_keys($rules))
        ->merge(array_keys($reflection->getConstant('COMMON_INPUT_RULES')))
        // CorePropertyValidator names these directly in its own messages.
        ->merge(['hidden', 'required', 'multiple', 'use_toggle_switch'])
        ->merge(['help_position', 'width', 'align', 'image.layout'])
        ->unique()
        ->sort()
        ->values()
        ->all();
}

it('maps every validated property key to an editor label in both locales', function () {
    foreach (['he', 'en'] as $locale) {
        $labels = propertyLabelCatalogue($locale)['form_property_labels'];

        // Arr::get, not array_key_exists: a key such as `image.layout` has to
        // be nested to be reachable by trans(), which reads the dot as a
        // nesting separator.
        $missing = collect(validatedPropertyKeys())
            ->reject(fn (string $key) => is_string(Arr::get($labels, $key)))
            ->values()
            ->all();

        expect($missing)->toBe([], "Missing {$locale} labels for: " . implode(', ', $missing));
    }
});

it('resolves a dotted key through trans, not just through the raw array', function () {
    // Guards the nesting: a flat 'image.layout' entry passes an array check but
    // trans() can never find it.
    foreach (['he', 'en'] as $locale) {
        expect(trans('validation.form_property_labels.image.layout', [], $locale))
            ->not->toBe('validation.form_property_labels.image.layout');
    }
});

it('proves the check is live by naming a key that is deliberately unmapped', function () {
    foreach (['he', 'en'] as $locale) {
        expect(Arr::get(propertyLabelCatalogue($locale)['form_property_labels'], 'not_a_real_property'))
            ->toBeNull();
    }
});

it('falls back to the raw key rather than rendering nothing', function () {
    expect(PropertyFieldLabel::for('a_key_that_does_not_exist'))->toBe('a_key_that_does_not_exist');
});

it('never returns an array when the key names a translation group', function () {
    // `form_property_labels` itself resolves to an array; interpolating that
    // into a validation message would be a fatal error.
    expect(PropertyFieldLabel::for(''))->toBeString();
});
