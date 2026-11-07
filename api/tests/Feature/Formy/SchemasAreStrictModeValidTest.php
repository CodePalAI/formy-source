<?php

use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\AI\Prompts\Form\PresentationRules;
use App\Service\AI\Prompts\Prompt;

/**
 * Every JSON schema this application hands to OpenAI is sent with
 * `"strict": true` (see `GptCompleter::setJsonSchema`). Strict mode is not a
 * hint — it is validated server-side before any generation happens, and a
 * schema that breaks its rules fails the *entire request*:
 *
 *   Invalid schema for response_format 'response_schema': 'required' is
 *   required to be supplied and to be an array including every key in
 *   properties. Missing 'form_title'.
 *
 * That is not a degraded answer. It is a 400 on every single turn, for every
 * user, until someone redeploys. It happened: a property was added to the chat
 * schema without being added to `required`, and the AI form editor was down for
 * everyone. Nothing caught it, because every test in the suite mocks the
 * OpenAI client — the only component that enforces these rules is the one that
 * is never running when the tests are.
 *
 * So the rules are enforced here instead. Four of them cover the failure modes
 * strict mode actually rejects:
 *
 *   1. Every object must list every one of its `properties` keys in
 *      `required`. Optionality in strict mode is expressed as a nullable
 *      *type* (`['string', 'null']`), never by leaving a key out.
 *   2. Every object must set `additionalProperties: false`.
 *   3. No `enum`, `anyOf`, `oneOf` or `allOf` may be empty. These are *built*
 *      here — the chat's block-type branches are filtered against the types the
 *      form's presentation mode allows — so a filter that matches nothing
 *      produces a schema that looks fine and fails every request.
 *   4. Every `$ref` must resolve against the schema's own definitions, which is
 *      what a renamed definition otherwise breaks.
 *
 * The walk covers `properties`, `items`, `anyOf`/`oneOf`/`allOf` branches and
 * shared `definitions`/`$defs`, because a violation anywhere in the tree fails
 * the whole request just the same.
 */

/** Collect strict-mode violations anywhere in a schema tree. */
function strictModeViolations(mixed $schema, string $path = '$', mixed $root = null): array
{
    if (!is_array($schema)) {
        return [];
    }

    $root ??= $schema;
    $violations = [];
    $types = (array) ($schema['type'] ?? []);

    // An object is anything declaring `type: object` — including the nullable
    // form `['object', 'null']`, which strict mode still validates as an object.
    if (in_array('object', $types, true) && array_key_exists('properties', $schema)) {
        $properties = array_keys((array) $schema['properties']);
        $required = array_key_exists('required', $schema) ? (array) $schema['required'] : null;

        if ($required === null) {
            $violations[] = "{$path}: object declares properties but no `required` array";
        } else {
            $missing = array_values(array_diff($properties, $required));
            if ($missing !== []) {
                $violations[] = sprintf(
                    '%s: `required` omits %s — strict mode rejects the whole request, '
                    . 'so mark optional keys nullable in `type` instead of leaving them out',
                    $path,
                    implode(', ', array_map(fn ($key) => "`{$key}`", $missing))
                );
            }

            // The reverse is rejected too, and is the easier mistake to make
            // when a property is renamed: `required` naming a key that no
            // longer exists.
            $unknown = array_values(array_diff($required, $properties));
            if ($unknown !== []) {
                $violations[] = sprintf(
                    '%s: `required` names %s, which is not in `properties`',
                    $path,
                    implode(', ', array_map(fn ($key) => "`{$key}`", $unknown))
                );
            }
        }

        if (($schema['additionalProperties'] ?? null) !== false) {
            $violations[] = "{$path}: object must set `additionalProperties: false`";
        }
    }

    // An empty `enum` or branch list is not a permissive schema, it is an
    // invalid one, and OpenAI rejects the request rather than ignoring the key.
    // This matters because both are *built*: the chat schema's branch list is
    // filtered down to the block types the form's presentation mode allows, so
    // a renamed type constant or a mode that permits nothing empties the list
    // silently and takes the whole chat down for everyone — the same shape of
    // outage as the missing `required` key, from a different direction.
    if (array_key_exists('enum', $schema) && (array) $schema['enum'] === []) {
        $violations[] = "{$path}: `enum` is empty, which OpenAI rejects — a filter has removed every value";
    }

    foreach (['anyOf', 'oneOf', 'allOf'] as $key) {
        if (array_key_exists($key, $schema) && (array) $schema[$key] === []) {
            $violations[] = "{$path}: `{$key}` is empty, which OpenAI rejects — a filter has removed every branch";
        }
    }

    // A `$ref` naming a definition that does not exist fails the request just
    // as hard, and is what a renamed definition leaves behind.
    if (is_string($schema['$ref'] ?? null)) {
        $ref = $schema['$ref'];
        $name = str_replace(['#/definitions/', '#/$defs/'], '', $ref);
        $known = array_merge(
            array_keys((array) ($root['definitions'] ?? [])),
            array_keys((array) ($root['$defs'] ?? []))
        );

        if (!in_array($name, $known, true)) {
            $violations[] = "{$path}: `\$ref` points at `{$ref}`, which no definition provides";
        }
    }

    foreach ((array) ($schema['properties'] ?? []) as $key => $child) {
        $violations = array_merge($violations, strictModeViolations($child, "{$path}.{$key}", $root));
    }

    foreach (['items', 'additionalProperties'] as $key) {
        if (is_array($schema[$key] ?? null)) {
            $violations = array_merge($violations, strictModeViolations($schema[$key], "{$path}.{$key}", $root));
        }
    }

    foreach (['anyOf', 'oneOf', 'allOf'] as $key) {
        foreach ((array) ($schema[$key] ?? []) as $index => $branch) {
            $violations = array_merge($violations, strictModeViolations($branch, "{$path}.{$key}[{$index}]", $root));
        }
    }

    foreach (['definitions', '$defs'] as $key) {
        foreach ((array) ($schema[$key] ?? []) as $name => $definition) {
            $violations = array_merge($violations, strictModeViolations($definition, "{$path}.{$key}.{$name}", $root));
        }
    }

    return $violations;
}

/**
 * Every schema the application can hand to OpenAI, keyed by where it came from.
 *
 * Prompts fall into two shapes: those with a literal `$jsonSchema` property and
 * those that build one from what they were asked to work on. The literal ones
 * are read without constructing anything; the rest are constructed with
 * synthesized arguments. Both are found by walking the prompt directory rather
 * than by listing classes here, so a prompt added next month is covered without
 * anyone remembering to come back.
 */
function allStructuredOutputSchemas(): array
{
    // Constructing a prompt builds a GptCompleter, which hands the configured
    // key straight to OpenAI::client() — and that argument is typed `string`,
    // so an *absent* key is a TypeError while an empty one is fine. Nothing is
    // ever sent, but the object has to exist, so this test would otherwise pass
    // or fail on whether a line happens to be present in someone's .env.
    config(['services.openai.api_key' => (string) config('services.openai.api_key')]);

    $root = base_path('app/Service/AI/Prompts');
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root));

    $schemas = [];
    $unreachable = [];

    foreach ($files as $file) {
        if ($file->getExtension() !== 'php') {
            continue;
        }

        $relative = str_replace([$root . DIRECTORY_SEPARATOR, '.php'], '', $file->getPathname());
        $class = 'App\\Service\\AI\\Prompts\\' . str_replace(DIRECTORY_SEPARATOR, '\\', $relative);

        if (!class_exists($class)) {
            continue;
        }

        $reflection = new ReflectionClass($class);
        if ($reflection->isAbstract() || !$reflection->isSubclassOf(Prompt::class)) {
            continue;
        }

        $name = $reflection->getShortName();

        // A literal schema is readable straight off the class, which keeps the
        // common case free of any need to build a valid constructor argument.
        $default = $reflection->getDefaultProperties()['jsonSchema'] ?? null;
        if (is_array($default)) {
            $schemas[$name] = $default;

            continue;
        }

        // Everything else builds its schema from its inputs, so it has to be
        // constructed. Anything that cannot be is recorded rather than skipped:
        // a prompt silently dropping out of this walk is how the outage this
        // test exists for would come back.
        try {
            $instance = $reflection->newInstanceArgs(synthesizedConstructorArgs($reflection));
        } catch (Throwable $e) {
            $unreachable[] = "{$name}: {$e->getMessage()}";

            continue;
        }

        $property = $reflection->getProperty('jsonSchema');
        $property->setAccessible(true);
        $built = $property->getValue($instance);

        if (is_array($built)) {
            $schemas[$name] = $built;
        }

        // A few prompts only build their schema once they know the blocks they
        // are working on, so a freshly constructed instance still holds null.
        // Their builders are public and static precisely so they can be reached
        // from here.
        foreach (['buildSchema', 'buildJsonSchema'] as $builder) {
            if (!$reflection->hasMethod($builder)) {
                continue;
            }

            $method = $reflection->getMethod($builder);
            if ($method->isStatic() && $method->getNumberOfRequiredParameters() === 0) {
                $result = $method->invoke(null);
                if (is_array($result)) {
                    $schemas["{$name}::{$builder}()"] = $result;
                }
            }
        }
    }

    // A capability the default construction withholds is a branch of the schema
    // this walk never sees. `FormChatEditPrompt` built with no params offers no
    // notification operations at all — which is correct behaviour and would
    // have left the entire notification half of the schema unchecked until the
    // first real turn on a saved form failed for everybody.
    $schemas['FormChatEditPrompt (every capability offered)'] = FormChatOperationSchemas::build(
        null,
        null,
        FormChatEditPrompt::allowedSettingsActions(),
        FormChatEditPrompt::allowedNotificationActions(['form_saved' => true]),
        offerDocumentImport: true,
    );

    // The parts of a long document after the first are asked for a narrower
    // schema, derived from the full one - a branch no constructor builds.
    $schemas['GenerateFormPrompt (continuation part)'] = \App\Service\AI\Prompts\Form\GenerateFormPrompt::continuationSchema(
        \App\Service\AI\Prompts\Form\GenerateFormPrompt::buildJsonSchema(),
    );

    if ($unreachable !== []) {
        throw new RuntimeException(
            "These prompts build a schema that this test could not reach, so it is unchecked. "
            . "Extend synthesizedConstructorArgs() rather than removing them:\n  "
            . implode("\n  ", $unreachable)
        );
    }

    return $schemas;
}

/**
 * Plausible arguments for a prompt constructor, derived from its signature.
 *
 * The values only have to be type-correct: a schema is built from the *shape*
 * of the inputs, and every prompt here defaults its optional parameters to
 * empty. Anything the synthesizer cannot type is left to the caller to report.
 */
function synthesizedConstructorArgs(ReflectionClass $reflection): array
{
    $constructor = $reflection->getConstructor();
    if ($constructor === null) {
        return [];
    }

    $args = [];

    foreach ($constructor->getParameters() as $parameter) {
        if ($parameter->isOptional()) {
            break;
        }

        $type = $parameter->getType();
        $name = $type instanceof ReflectionNamedType ? $type->getName() : null;

        $args[] = match ($name) {
            'string' => 'בדיקה',
            'array' => [],
            'int' => 0,
            'float' => 0.0,
            'bool' => false,
            default => $name !== null && class_exists($name)
                ? new $name()
                : throw new RuntimeException("cannot synthesize \${$parameter->getName()}"),
        };
    }

    return $args;
}

it('finds every prompt that asks OpenAI for structured output', function () {
    $schemas = allStructuredOutputSchemas();

    // A floor, not an inventory: the point is that the walk is finding prompts
    // at all. An assertion naming each one would have to be edited every time a
    // prompt is added, which is exactly the maintenance this test exists to
    // avoid.
    expect(count($schemas))->toBeGreaterThanOrEqual(6);

    // The chat schema is named explicitly because it is the one that went down,
    // and because it is built in a constructor rather than declared inline —
    // the shape most likely to fall out of the walk unnoticed.
    expect(array_keys($schemas))->toContain('FormChatEditPrompt')
        ->toContain('FormChatEditPrompt (every capability offered)');
});

it('keeps every schema valid under OpenAI strict mode', function () {
    $failures = [];

    foreach (allStructuredOutputSchemas() as $name => $schema) {
        foreach (strictModeViolations($schema, $name) as $violation) {
            $failures[] = $violation;
        }
    }

    expect($failures)->toBe([], "Schemas OpenAI would reject outright:\n  " . implode("\n  ", $failures));
});

it('rejects the exact shape that took the chat down', function () {
    // The regression, reduced: a property added to `properties` and forgotten
    // in `required`. If this stops failing, the check above has stopped
    // checking anything.
    $broken = [
        'type' => 'object',
        'additionalProperties' => false,
        'required' => ['summary'],
        'properties' => [
            'summary' => ['type' => 'string'],
            'form_title' => ['type' => ['string', 'null']],
        ],
    ];

    expect(strictModeViolations($broken))->toHaveCount(1)
        ->and(strictModeViolations($broken)[0])->toContain('form_title');
});

it('rejects a nested violation, not just a top-level one', function () {
    $nested = [
        'type' => 'object',
        'additionalProperties' => false,
        'required' => ['items'],
        'properties' => [
            'items' => [
                'type' => 'array',
                'items' => [
                    'anyOf' => [
                        [
                            'type' => 'object',
                            'additionalProperties' => false,
                            'required' => [],
                            'properties' => ['ref' => ['type' => 'string']],
                        ],
                    ],
                ],
            ],
        ],
    ];

    $violations = strictModeViolations($nested);

    expect($violations)->toHaveCount(1)
        ->and($violations[0])->toContain('items.anyOf[0]')
        ->and($violations[0])->toContain('ref');
});

it('rejects an object that forgot additionalProperties', function () {
    $open = [
        'type' => 'object',
        'required' => ['summary'],
        'properties' => ['summary' => ['type' => 'string']],
    ];

    expect(strictModeViolations($open))->toHaveCount(1)
        ->and(strictModeViolations($open)[0])->toContain('additionalProperties');
});

it('rejects a branch list that a filter emptied', function () {
    // How this happens for real: the chat schema's block-type branches are
    // filtered against the types the form's presentation mode allows, so a
    // renamed type constant or a mode allowing nothing leaves `anyOf: []`.
    // Nothing in the schema looks wrong; the request just fails.
    $emptied = [
        'type' => 'object',
        'additionalProperties' => false,
        'required' => ['block'],
        'properties' => ['block' => ['anyOf' => []]],
    ];

    expect(strictModeViolations($emptied))->toHaveCount(1)
        ->and(strictModeViolations($emptied)[0])->toContain('anyOf');
});

it('rejects an enum a filter emptied', function () {
    $emptied = [
        'type' => 'object',
        'additionalProperties' => false,
        'required' => ['mode'],
        'properties' => ['mode' => ['type' => 'string', 'enum' => []]],
    ];

    expect(strictModeViolations($emptied))->toHaveCount(1)
        ->and(strictModeViolations($emptied)[0])->toContain('enum');
});

it('rejects a $ref left behind by a renamed definition', function () {
    $dangling = [
        'type' => 'object',
        'additionalProperties' => false,
        'required' => ['block'],
        'definitions' => ['textBlock' => ['type' => 'string']],
        'properties' => ['block' => ['$ref' => '#/definitions/oldTextBlock']],
    ];

    expect(strictModeViolations($dangling))->toHaveCount(1)
        ->and(strictModeViolations($dangling)[0])->toContain('oldTextBlock');
});

it('offers the AI real block types in both presentation modes', function () {
    // The two checks above describe a shape. This one checks the actual value,
    // for both of the modes a form can be in, because the branch list is built
    // by filtering definition refs against a list of type names — and those two
    // lists live in different classes. Rename a type on one side only and the
    // filter quietly drops the blocks it can no longer match: not an outage,
    // just an assistant that has silently forgotten how to add a rating field.
    foreach ([PresentationRules::MODE_CLASSIC, PresentationRules::MODE_FOCUSED] as $mode) {
        $allowed = FormChatEditPrompt::allowedFieldTypes(['presentation_style' => $mode]);
        $branches = FormFieldSchemas::propertyAnyOf($allowed);

        expect($branches)->not->toBeEmpty("{$mode} allows no block type at all");

        // Every name the mode allows has to survive the filter, otherwise the
        // two lists have drifted.
        $resolved = array_filter(array_map(
            fn (string $type): ?string => collect(FormFieldSchemas::PROPERTY_REFS)
                ->first(fn (string $ref) => FormFieldSchemas::typeForRef($ref) === $type),
            $allowed
        ));

        expect(count($resolved))->toBe(
            count($allowed),
            "{$mode} names block types that no schema definition emits: "
            . implode(', ', array_diff($allowed, array_map(
                fn (string $ref) => FormFieldSchemas::typeForRef($ref),
                (array) $resolved
            )))
        );
    }
});
