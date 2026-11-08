<?php

namespace App\Service\Fireberry\Templates;

use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\Form;

/**
 * Resolves a template's mapping against an organization's live field list.
 *
 * Fireberry organizations differ: system fields such as the deal total are
 * org-level (`pcfsystemfield101`), admins delete and retype fields, and
 * picklists change. Every mapping entry names candidates; this picks the
 * first that exists with a compatible type (and label, where the candidate
 * says so), records what it found, and reports anything that would make a
 * send or a write-back wrong. A required entry with nowhere to go makes the
 * template `broken`, which blocks sending it; an optional one is dropped
 * with a `warning`.
 *
 * Metadata comes from the component (Fireberry's SDK), keyed by object type:
 * `[1 => [['name','label','type','readonly','required','options'], …], 4 => …]`.
 */
final class MappingResolver
{
    /** Formy field types each Fireberry field type can carry. */
    public const COMPATIBLE = [
        'text' => ['text', 'email', 'phone_number', 'url', 'number', 'select'],
        'textArea' => ['text'],
        'richText' => ['text'],
        'telephone' => ['phone_number', 'text'],
        'emailAddress' => ['email', 'text'],
        'url' => ['url', 'text'],
        'number' => ['number', 'rating', 'scale', 'slider'],
        'date' => ['date'],
        'dateTime' => ['date'],
        'picklist' => ['select', 'checkbox'],
    ];

    /** @return array{mapping: array, health: string, issues: list<array>, fingerprint: string} */
    public function resolve(FireberryTemplate $template, Form $form, array $metadata): array
    {
        $mapping = is_array($template->mapping) ? $template->mapping : ['version' => 1, 'entries' => []];
        $formFields = collect((array) $form->properties)->filter(fn ($f) => is_array($f) && isset($f['id']))
            ->keyBy(fn ($f) => (string) $f['id']);
        $issues = [];
        $entries = [];

        foreach ((array) ($mapping['entries'] ?? []) as $entry) {
            if (! is_array($entry) || ! isset($entry['field'])) {
                continue;
            }

            $objectType = ($entry['target'] ?? 'self') === 'account' ? 1 : (int) $template->object_type;
            $formField = $formFields->get((string) $entry['field']);
            $required = (bool) ($entry['required'] ?? true);

            if ($formField === null) {
                $issues[] = $this->issue($entry, 'form_field_missing', $required ? 'blocking' : 'warning');
                $entries[] = array_merge($entry, ['status' => 'form_field_missing']);
                continue;
            }

            if (! isset($metadata[$objectType]) || ! is_array($metadata[$objectType])) {
                // Not checked yet for this object: keep the entry as it is.
                $entries[] = $entry;
                continue;
            }

            $available = collect($metadata[$objectType])->filter(fn ($f) => is_array($f) && isset($f['name']))
                ->keyBy(fn ($f) => (string) $f['name']);
            $picked = $this->pick($entry, $available, (string) ($formField['type'] ?? ''));

            if ($picked === null) {
                $issues[] = $this->issue($entry, 'fireberry_field_missing', $required ? 'blocking' : 'warning');
                $entries[] = array_merge($entry, ['status' => 'fireberry_field_missing']);
                continue;
            }

            $resolved = array_merge($entry, [
                'fb_field' => (string) $picked['name'],
                'fb_type' => (string) ($picked['type'] ?? $entry['fb_type'] ?? 'text'),
                'fb_label' => (string) ($picked['label'] ?? $picked['name']),
                'status' => 'ok',
            ]);

            if (($picked['type'] ?? null) === 'picklist') {
                $resolved['fb_options'] = array_values(array_map(fn ($o) => [
                    'value' => $o['value'] ?? null,
                    'label' => (string) ($o['textValue'] ?? $o['label'] ?? $o['name'] ?? ''),
                ], array_filter((array) ($picked['options'] ?? []), 'is_array')));
            }

            if (! empty($picked['readonly'])) {
                $resolved['write_back'] = 'never';
                $issues[] = $this->issue($entry, 'fireberry_field_readonly', 'info');
            }

            $entries[] = $resolved;
        }

        $health = match (true) {
            collect($issues)->contains('severity', 'blocking') => FireberryTemplate::HEALTH_BROKEN,
            collect($issues)->contains('severity', 'warning') => FireberryTemplate::HEALTH_WARNING,
            default => FireberryTemplate::HEALTH_OK,
        };

        return [
            'mapping' => ['version' => 1, 'entries' => $entries],
            'health' => $health,
            'issues' => $issues,
            'fingerprint' => $this->fingerprint($metadata),
        ];
    }

    private function pick(array $entry, $available, string $formType): ?array
    {
        $candidates = (array) ($entry['candidates'] ?? [['name' => $entry['fb_field'] ?? null]]);

        foreach ($candidates as $candidate) {
            $name = is_array($candidate) ? ($candidate['name'] ?? null) : $candidate;
            $field = is_string($name) ? $available->get($name) : null;

            if ($field === null) {
                continue;
            }

            $type = (string) ($field['type'] ?? '');
            $label = (string) ($field['label'] ?? '');

            if (is_array($candidate) && isset($candidate['type']) && $candidate['type'] !== $type) {
                continue;
            }
            if (is_array($candidate) && isset($candidate['label_contains']) && ! str_contains($label, (string) $candidate['label_contains'])) {
                continue;
            }
            if (is_array($candidate) && isset($candidate['label_excludes']) && str_contains($label, (string) $candidate['label_excludes'])) {
                continue;
            }
            if (! in_array($formType, self::COMPATIBLE[$type] ?? [], true)) {
                continue;
            }

            return $field;
        }

        return null;
    }

    private function issue(array $entry, string $code, string $severity): array
    {
        return [
            'field' => (string) $entry['field'],
            'fb_field' => $entry['fb_field'] ?? null,
            'code' => $code,
            'severity' => $severity,
        ];
    }

    private function fingerprint(array $metadata): string
    {
        $shape = [];
        foreach ($metadata as $objectType => $fields) {
            foreach ((array) $fields as $field) {
                if (is_array($field) && isset($field['name'])) {
                    $shape[$objectType][] = [$field['name'], $field['type'] ?? null, count((array) ($field['options'] ?? []))];
                }
            }
            if (isset($shape[$objectType])) {
                sort($shape[$objectType]);
            }
        }
        ksort($shape);

        return hash('sha256', (string) json_encode($shape));
    }
}
