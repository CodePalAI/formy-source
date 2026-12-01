<?php

namespace App\Service\AI\Prompts\Form;

use App\Service\AI\FormChat\FormChatSettingsEditor;
use App\Service\AI\FormChat\FormSettingsCatalog;

/**
 * The `settings_operations` half of the chat response schema, built from
 * `FormSettingsCatalog` so the shape the model answers in and the rules its
 * answer is held to cannot drift apart.
 *
 * Every setting is nullable and every setting is required, which reads like a
 * contradiction and is not. OpenAI's strict structured-output mode requires
 * each property of each object to appear in `required`, so "send only what you
 * are changing" is not expressible; `null` carries that meaning instead. The
 * model therefore always sends a complete branding object and leaves as `null`
 * everything the owner did not ask about.
 *
 * Grouping matters for the same reason a settings panel has tabs. A flat list
 * of thirty toggles invites a model to answer a request about colour by also
 * forming an opinion about spam protection; an action named `set_branding`
 * whose object contains only branding does not.
 */
final class FormSettingsSchemas
{
    /**
     * The operation objects, in the order the catalog declares them.
     *
     * @param  array<int, string>|null $allowedActions restricts the offered
     *         actions; null offers all of them
     * @return array<int, array>
     */
    public static function operations(?array $allowedActions = null): array
    {
        $operations = [];

        foreach (FormSettingsCatalog::spec() as $action => $descriptors) {
            if ($allowedActions !== null && ! in_array($action, $allowedActions, true)) {
                continue;
            }

            $operations[] = self::operation($action, $descriptors);
        }

        return $operations;
    }

    /**
     * The array schema for `settings_operations`, or null when this account can
     * change no settings at all.
     */
    public static function schema(?array $allowedActions = null): ?array
    {
        $operations = self::operations($allowedActions);

        if ($operations === []) {
            return null;
        }

        return [
            'type' => 'array',
            'description' => 'Changes to the form itself rather than to its questions: how it looks, how it behaves while being filled, what the respondent sees after sending it, what is recorded, and whether a PDF is produced. These are applied, not proposed. Return an empty array unless the request is about one of them. One operation per group, and within it leave every setting the owner did not ask about as null.',
            'items' => ['anyOf' => $operations],
        ];
    }

    /**
     * @param array<string, array> $descriptors
     */
    private static function operation(string $action, array $descriptors): array
    {
        $properties = ['action' => ['type' => 'string', 'enum' => [$action]]];

        foreach ($descriptors as $key => $descriptor) {
            $properties[$key] = self::property($descriptor);
        }

        return [
            'type' => 'object',
            'title' => str_replace(' ', '', ucwords(str_replace('_', ' ', $action))),
            'description' => self::actionDescription($action),
            'required' => array_keys($properties),
            'additionalProperties' => false,
            'properties' => $properties,
        ];
    }

    private static function property(array $descriptor): array
    {
        $type = match ($descriptor['kind']) {
            'bool' => 'boolean',
            'int' => 'number',
            default => 'string',
        };

        $property = [
            'type' => [$type, 'null'],
            'description' => self::description($descriptor),
        ];

        // An enum has to admit null explicitly: a nullable type whose enum
        // omits null is a contradiction strict mode rejects outright, taking
        // the whole request with it rather than the one property.
        if ($descriptor['kind'] === 'enum') {
            $property['enum'] = [...$descriptor['values'], null];
        }

        return $property;
    }

    private static function description(array $descriptor): string
    {
        $parts = [$descriptor['hint']];

        if ($descriptor['kind'] === 'enum') {
            $parts[] = 'One of: ' . implode(', ', $descriptor['values']) . '.';
        }

        if (in_array($descriptor['kind'], ['text', 'rich', 'url'], true) && isset($descriptor['max'])) {
            $parts[] = 'At most ' . $descriptor['max'] . ' characters'
                . ($descriptor['kind'] === 'rich' ? ' of visible text, excluding the HTML tags around it' : '') . '.';
        }

        if ($descriptor['kind'] === 'int' && isset($descriptor['min'], $descriptor['max'])) {
            $parts[] = 'A whole number between ' . $descriptor['min'] . ' and ' . $descriptor['max'] . '.';
        }

        if ($descriptor['nullable'] ?? false) {
            $parts[] = $descriptor['kind'] === 'int'
                ? 'Send ' . FormChatSettingsEditor::CLEAR_NUMBER . ' to remove it entirely.'
                : 'Send an empty string to clear it entirely.';
        }

        $parts[] = 'Null leaves this setting exactly as the owner has it.';

        return implode(' ', $parts);
    }

    private static function actionDescription(string $action): string
    {
        return match ($action) {
            FormSettingsCatalog::ACTION_BRANDING => 'How the form looks: its accent colour, theme, corners, size and light or dark appearance.',
            FormSettingsCatalog::ACTION_EXPERIENCE => 'How the form behaves while it is being filled in and sent.',
            FormSettingsCatalog::ACTION_SUCCESS_PAGE => 'What the respondent sees after sending the form.',
            FormSettingsCatalog::ACTION_PRIVACY => 'What is recorded about a respondent, and who can find the form.',
            FormSettingsCatalog::ACTION_SEO => 'How the form\'s link appears when it is shared in a message, an email or a search result.',
            FormSettingsCatalog::ACTION_DOCUMENTS => 'Whether each response is turned into a PDF, and where that PDF goes.',
            default => '',
        };
    }
}
