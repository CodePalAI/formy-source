<?php

use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\Forms\FormCleaner;

/**
 * The generator must not author capabilities the account's plan cannot keep.
 *
 * Not a style preference. `FormCleaner` strips paid values on save and reports
 * each one to the author as a capability that was not kept, so a setting the
 * *model* chose becomes a warning about a feature the author has never seen.
 * The reported case: a Free account asked for a contact form and was told, on
 * the next screen, that its SEO settings could not be saved on this plan.
 */

/** Generation params for a plan that includes none of the gated capabilities. */
function planWithoutPaidFeatures(): array
{
    return [
        GeneratedFormCapabilities::PARAM_KEY => array_fill_keys(
            GeneratedFormCapabilities::featureKeys(),
            false,
        ),
    ];
}

/** Generation params for a plan that includes all of them. */
function planWithPaidFeatures(): array
{
    return [
        GeneratedFormCapabilities::PARAM_KEY => array_fill_keys(
            GeneratedFormCapabilities::featureKeys(),
            true,
        ),
    ];
}

/** A field block in the shape the model emits, with `core` still nested. */
function gatedBlueprintBlock(array $flags): array
{
    return array_merge([
        'type' => 'text',
        'core' => ['ref' => 'reference', 'name' => 'מספר הזמנה'],
    ], $flags);
}

it('omits plan-gated settings from the generation schema', function () {
    $schema = GenerateFormPrompt::buildJsonSchema(
        null,
        GeneratedFormCapabilities::fromParams(planWithoutPaidFeatures()),
    );

    foreach (array_keys(GeneratedFormCapabilities::FORM_SETTING_FEATURES) as $key) {
        expect($schema['properties'])->not->toHaveKey($key)
            ->and($schema['required'])->not->toContain($key);
    }

    // Gating a paid setting must not cost the author the free ones that make a
    // generated form more than a list of questions.
    expect($schema['properties'])->toHaveKeys(['title', 'properties', 'theme', 'success_template']);
});

it('keeps plan-gated settings for accounts entitled to them', function () {
    $unrestricted = array_keys(GenerateFormPrompt::buildJsonSchema()['properties']);
    $schema = GenerateFormPrompt::buildJsonSchema(
        null,
        GeneratedFormCapabilities::fromParams(planWithPaidFeatures()),
    );

    // Only the gated keys the schema actually offers: the map also covers
    // settings the sanitizer guards for the chat and fields prompts, which have
    // no place in the form schema.
    $gated = array_intersect(array_keys(GeneratedFormCapabilities::FORM_SETTING_FEATURES), $unrestricted);
    expect($gated)->not->toBeEmpty();

    foreach ($gated as $key) {
        expect($schema['properties'])->toHaveKey($key)
            ->and($schema['required'])->toContain($key);
    }
});

it('leaves the schema unrestricted when no plan context was supplied', function () {
    expect(GenerateFormPrompt::buildJsonSchema()['properties'])->toHaveKey('seo_meta');
});

it('does not ask the model for SEO metadata the plan cannot keep', function () {
    $build = function (array $params): string {
        $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
        (new ReflectionProperty($prompt, 'params'))->setValue($prompt, $params + ['presentation_style' => 'classic']);
        (new ReflectionProperty($prompt, 'formPrompt'))->setValue($prompt, 'טופס יצירת קשר');

        return (new ReflectionMethod($prompt, 'buildPrompt'))->invoke($prompt);
    };

    expect($build(planWithoutPaidFeatures()))->not->toContain('seo_meta')
        ->and($build(planWithPaidFeatures()))->toContain('seo_meta')
        // The mode-specific guidance shares the same placeholder and must
        // survive the gated case.
        ->and($build(planWithoutPaidFeatures()))->toContain('dashboard-like forms');
});

it('strips plan-gated form settings from a blueprint', function () {
    $sanitized = FormBlueprintSanitizer::make(planWithoutPaidFeatures())->sanitize([
        'title' => 'יצירת קשר',
        'seo_meta' => ['page_title' => 'צרו קשר', 'page_description' => 'נשמח לשמוע מכם'],
        'redirect_url' => 'https://example.com/thanks',
        'properties' => [],
    ]);

    expect($sanitized)->not->toHaveKey('seo_meta')
        ->and($sanitized)->not->toHaveKey('redirect_url')
        ->and($sanitized['title'])->toBe('יצירת קשר');
});

it('keeps blueprint settings the plan does include', function () {
    $sanitized = FormBlueprintSanitizer::make(planWithPaidFeatures() + [
        'author_prompt' => 'טופס יצירת קשר, ואחרי השליחה להעביר ל-https://example.com/thanks',
    ])->sanitize([
        'title' => 'יצירת קשר',
        'seo_meta' => ['page_title' => 'צרו קשר'],
        'redirect_url' => 'https://example.com/thanks',
        'properties' => [],
    ]);

    expect($sanitized['seo_meta'])->toBe(['page_title' => 'צרו קשר'])
        ->and($sanitized['redirect_url'])->toBe('https://example.com/thanks');
});

it('strips plan-gated field flags from generated blocks', function () {
    $sanitized = FormBlueprintSanitizer::make(planWithoutPaidFeatures())->sanitize([
        'title' => 'הרשמה',
        'properties' => [
            gatedBlueprintBlock(['secret_input' => true, 'generates_auto_increment_id' => true]),
        ],
    ]);

    expect($sanitized['properties'][0])->not->toHaveKey('secret_input')
        ->and($sanitized['properties'][0])->not->toHaveKey('generates_auto_increment_id');
});

it('strips plan-gated auto-number formatting and next number', function () {
    $sanitized = FormBlueprintSanitizer::make(planWithoutPaidFeatures())->sanitize([
        'title' => 'קבלות',
        'auto_increment_next' => 1044,
        'properties' => [
            gatedBlueprintBlock([
                'generates_auto_increment_id' => true,
                'auto_increment_prefix' => '2027-',
                'auto_increment_min_digits' => 4,
            ]),
        ],
    ]);

    expect($sanitized)->not->toHaveKey('auto_increment_next')
        ->and($sanitized['properties'][0])->not->toHaveKey('generates_auto_increment_id')
        ->and($sanitized['properties'][0])->not->toHaveKey('auto_increment_prefix')
        ->and($sanitized['properties'][0])->not->toHaveKey('auto_increment_min_digits');
});

it('keeps field flags the plan does include', function () {
    $sanitized = FormBlueprintSanitizer::make(planWithPaidFeatures())->sanitize([
        'title' => 'הרשמה',
        'properties' => [
            gatedBlueprintBlock(['generates_auto_increment_id' => true]),
        ],
    ]);

    expect($sanitized['properties'][0]['generates_auto_increment_id'])->toBeTrue();
});

it('keeps auto-number formatting and next number the plan includes', function () {
    $sanitized = FormBlueprintSanitizer::make(planWithPaidFeatures())->sanitize([
        'title' => 'קבלות',
        'auto_increment_next' => 1044,
        'properties' => [
            gatedBlueprintBlock([
                'generates_auto_increment_id' => true,
                'auto_increment_prefix' => '2027-',
                'auto_increment_min_digits' => 4,
            ]),
        ],
    ]);

    expect($sanitized['auto_increment_next'])->toBe(1044)
        ->and($sanitized['properties'][0]['auto_increment_prefix'])->toBe('2027-')
        ->and($sanitized['properties'][0]['auto_increment_min_digits'])->toBe(4);
});

/**
 * The guard that keeps this from decaying: a paid setting added to the
 * generator's schema without a matching entry in `GeneratedFormCapabilities`
 * would be authored for every account and stripped on save for most of them,
 * which is the bug this file exists to prevent.
 */
it('gates every generated setting that the save path would strip', function () {
    $defaults = (new ReflectionClass(FormCleaner::class))->getProperty('formDefaults');
    $defaults->setAccessible(true);
    $strippable = array_keys($defaults->getValue(new FormCleaner()));

    $generated = array_keys(GenerateFormPrompt::buildJsonSchema()['properties']);
    $ungated = array_values(array_diff(
        array_intersect($generated, $strippable),
        array_keys(GeneratedFormCapabilities::FORM_SETTING_FEATURES),
    ));

    expect($ungated)->toBe([]);
});

/**
 * "חתימה וחותמת" is a setting of the signature field, sold on `file_upload`.
 * It is a choice of three values rather than a switch, so "off" is never a
 * paid value: an assistant may always turn the stamp off.
 */
function stampedSignatureBlueprint(mixed $stamp, string $type = 'signature'): array
{
    return [
        'title' => 'אישור הזמנה',
        'properties' => [
            ['type' => $type, 'core' => ['ref' => 'approval', 'name' => 'חתימה וחותמת'], 'signature_stamp' => $stamp],
        ],
    ];
}

it('keeps the signature stamp only for plans that include it', function () {
    $kept = FormBlueprintSanitizer::make(planWithPaidFeatures())->sanitize(stampedSignatureBlueprint('required'));
    $stripped = FormBlueprintSanitizer::make(planWithoutPaidFeatures())->sanitize(stampedSignatureBlueprint('required'));

    expect($kept['properties'][0]['signature_stamp'])->toBe('required')
        ->and($stripped['properties'][0])->not->toHaveKey('signature_stamp')
        ->and($stripped['properties'][0]['type'])->toBe('signature');
});

it('drops a signature stamp that is not one of its values or not on a signature', function (mixed $stamp, string $type) {
    $sanitized = FormBlueprintSanitizer::make(planWithPaidFeatures())->sanitize(stampedSignatureBlueprint($stamp, $type));

    expect($sanitized['properties'][0])->not->toHaveKey('signature_stamp');
})->with([
    'an unknown value' => ['always', 'signature'],
    'a boolean' => [true, 'signature'],
    'a text field' => ['required', 'text'],
]);

it('reads the signature stamp as a choice, so turning it off is never gated', function () {
    expect(GeneratedFormCapabilities::FIELD_FLAG_FEATURES['signature_stamp'])->toBe('file_upload')
        ->and(GeneratedFormCapabilities::enablesFieldFlag('signature_stamp', 'required'))->toBeTrue()
        ->and(GeneratedFormCapabilities::enablesFieldFlag('signature_stamp', 'optional'))->toBeTrue()
        ->and(GeneratedFormCapabilities::enablesFieldFlag('signature_stamp', 'off'))->toBeFalse()
        ->and(GeneratedFormCapabilities::enablesFieldFlag('signature_stamp', null))->toBeFalse()
        ->and(GeneratedFormCapabilities::disablesFieldFlag('signature_stamp', 'off'))->toBeTrue()
        ->and(GeneratedFormCapabilities::disablesFieldFlag('signature_stamp', false))->toBeFalse()
        ->and(GeneratedFormCapabilities::disablesFieldFlag('secret_input', false))->toBeTrue();
});

it('asks the generator for the stamp setting on signature fields', function () {
    $signature = \App\Service\AI\Prompts\Form\FormFieldSchemas::FIELD_TYPE_DEFINITIONS['signatureProperty'];

    expect($signature['properties']['signature_stamp']['enum'])->toBe(['off', 'optional', 'required'])
        ->and($signature['required'])->toContain('signature_stamp');
});
