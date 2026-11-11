<?php

namespace App\Service\AI\Prompts\Form;

use App\Service\AI\FormChat\FormNotificationCatalog;

/**
 * The `notification_operations` half of the chat response schema, built from
 * `FormNotificationCatalog` so the shape the model answers in and the rules its
 * answer is held to cannot drift apart.
 *
 * The same nullable-and-required arrangement the settings schema uses, for the
 * same strict-mode reason: "send only what you are changing" is not expressible,
 * so `null` carries it.
 *
 * One thing is spelled out here rather than left to the prompt, because the
 * schema is the only text the model is guaranteed to read: the recipient list
 * may hold nothing the owner has not written out themselves. The editor
 * enforces it regardless — an address that cannot be found in the owner's own
 * words is dropped and reported — but a model told the rule up front does not
 * spend the turn having a plausible guess refused.
 */
final class FormNotificationSchemas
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

        foreach (FormNotificationCatalog::spec() as $action => $descriptors) {
            if ($allowedActions !== null && ! in_array($action, $allowedActions, true)) {
                continue;
            }

            $operations[] = self::operation($action, $descriptors);
        }

        return $operations;
    }

    /**
     * The array schema for `notification_operations`, or null when this turn
     * can change no notification at all.
     */
    public static function schema(?array $allowedActions = null): ?array
    {
        $operations = self::operations($allowedActions);

        if ($operations === []) {
            return null;
        }

        return [
            'type' => 'array',
            'description' => 'The emails this form sends when it is submitted: the copy the owner receives, and the confirmation the person who filled it in receives. These are applied and SAVED immediately — unlike every other change in this answer, they are not part of the form the owner can undo. Return an empty array unless the request is about them. At most one operation per audience.',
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
        if ($descriptor['kind'] === 'recipients') {
            return [
                'type' => ['array', 'null'],
                'items' => ['type' => 'string'],
                'description' => self::description($descriptor),
            ];
        }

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

        if (in_array($descriptor['kind'], ['text', 'rich'], true) && isset($descriptor['max'])) {
            $parts[] = 'At most ' . $descriptor['max'] . ' characters'
                . ($descriptor['kind'] === 'rich' ? ' of visible text, excluding the HTML tags around it' : '') . '.';
        }

        if ($descriptor['kind'] === 'recipients') {
            $parts[] = 'At most ' . $descriptor['max'] . ' addresses, and every one of them must appear word for word in a message the owner has written in this conversation. An address you worked out from a company, a domain or a person\'s name is refused and reported, whether or not it turns out to be real.';
        }

        if ($descriptor['nullable'] ?? false) {
            $parts[] = 'Send an empty string to clear it entirely.';
        }

        $parts[] = ($descriptor['required'] ?? false)
            ? 'Required: an operation without it cannot be carried out.'
            : 'Null leaves this exactly as the owner has it.';

        return implode(' ', $parts);
    }

    private static function actionDescription(string $action): string
    {
        return match ($action) {
            FormNotificationCatalog::ACTION_OWNER => 'The email the form owner receives each time somebody submits the form. Use this for "תעדכן אותי כשמישהו ממלא" and for rewording a notification that already exists.',
            FormNotificationCatalog::ACTION_RESPONDENT => 'The confirmation the person who filled the form in receives. Use this for "שישלח אישור למי שממלא". It needs an email question in the form to be addressed to.',
            FormNotificationCatalog::ACTION_PAUSE => 'Stop sending one of these emails, keeping its wording so it can be started again.',
            FormNotificationCatalog::ACTION_RESUME => 'Start sending a paused notification again.',
            default => '',
        };
    }
}
