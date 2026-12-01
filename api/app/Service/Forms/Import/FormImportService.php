<?php

namespace App\Service\Forms\Import;

use Illuminate\Support\Str;

/**
 * Converts exported form definitions from third-party builders into Formy's
 * block/property schema. Each provider has a small mapper; unknown field types
 * fall back to a text block so nothing is lost. Formy-owned.
 */
class FormImportService
{
    public const PROVIDERS = ['typeform', 'tally', 'google_forms', 'fillout'];

    /**
     * @return array{title: string, properties: array<int, array<string, mixed>>}
     */
    public function import(string $provider, array $payload): array
    {
        return match ($provider) {
            'typeform' => $this->fromTypeform($payload),
            'tally' => $this->fromTally($payload),
            'google_forms' => $this->fromGoogleForms($payload),
            'fillout' => $this->fromFillout($payload),
            default => throw new \InvalidArgumentException('Unsupported import provider'),
        };
    }

    private function fromTypeform(array $p): array
    {
        $title = $p['title'] ?? 'טופס מיובא';
        $fields = $p['fields'] ?? [];
        $map = [
            'short_text' => 'text', 'long_text' => 'text', 'email' => 'email',
            'phone_number' => 'phone_number', 'number' => 'number', 'website' => 'url',
            'date' => 'date', 'rating' => 'rating', 'opinion_scale' => 'scale',
            'yes_no' => 'checkbox', 'dropdown' => 'select', 'multiple_choice' => 'select',
        ];

        $properties = [];
        foreach ($fields as $f) {
            $type = $map[$f['type'] ?? ''] ?? 'text';
            $options = collect($f['properties']['choices'] ?? [])
                ->map(fn ($c) => $c['label'] ?? '')->filter()->values()->all();
            $properties[] = $this->block($type, $f['title'] ?? 'שדה', $options, !empty($f['validations']['required']));
        }

        return ['title' => $title, 'properties' => $properties];
    }

    private function fromTally(array $p): array
    {
        $title = $p['name'] ?? $p['title'] ?? 'טופס מיובא';
        $blocks = $p['blocks'] ?? $p['fields'] ?? [];
        $map = [
            'INPUT_TEXT' => 'text', 'TEXTAREA' => 'text', 'INPUT_EMAIL' => 'email',
            'INPUT_PHONE_NUMBER' => 'phone_number', 'INPUT_NUMBER' => 'number',
            'INPUT_LINK' => 'url', 'INPUT_DATE' => 'date', 'DROPDOWN' => 'select',
            'MULTIPLE_CHOICE' => 'select', 'CHECKBOXES' => 'multi_select', 'RATING' => 'rating',
        ];

        $properties = [];
        foreach ($blocks as $b) {
            $type = $map[$b['type'] ?? ''] ?? 'text';
            $options = collect($b['options'] ?? [])->map(fn ($o) => $o['text'] ?? $o['name'] ?? '')->filter()->values()->all();
            $properties[] = $this->block($type, $b['title'] ?? $b['label'] ?? 'שדה', $options, !empty($b['required']));
        }

        return ['title' => $title, 'properties' => $properties];
    }

    private function fromGoogleForms(array $p): array
    {
        $title = $p['info']['title'] ?? $p['title'] ?? 'טופס מיובא';
        $items = $p['items'] ?? [];
        $properties = [];
        foreach ($items as $item) {
            $q = $item['questionItem']['question'] ?? null;
            if (!$q) {
                continue;
            }
            $required = !empty($q['required']);
            if (isset($q['choiceQuestion'])) {
                $options = collect($q['choiceQuestion']['options'] ?? [])->pluck('value')->filter()->values()->all();
                $type = ($q['choiceQuestion']['type'] ?? '') === 'CHECKBOX' ? 'multi_select' : 'select';
                $properties[] = $this->block($type, $item['title'] ?? 'שדה', $options, $required);
            } elseif (isset($q['scaleQuestion'])) {
                $properties[] = $this->block('scale', $item['title'] ?? 'שדה', [], $required);
            } elseif (isset($q['dateQuestion'])) {
                $properties[] = $this->block('date', $item['title'] ?? 'שדה', [], $required);
            } else {
                $properties[] = $this->block('text', $item['title'] ?? 'שדה', [], $required);
            }
        }

        return ['title' => $title, 'properties' => $properties];
    }

    private function fromFillout(array $p): array
    {
        $title = $p['name'] ?? $p['title'] ?? 'טופס מיובא';
        $questions = $p['questions'] ?? $p['fields'] ?? [];
        $map = [
            'ShortAnswer' => 'text', 'LongAnswer' => 'text', 'Email' => 'email',
            'PhoneNumber' => 'phone_number', 'NumberInput' => 'number', 'URLInput' => 'url',
            'DatePicker' => 'date', 'Dropdown' => 'select', 'MultipleChoice' => 'select',
            'Checkboxes' => 'multi_select', 'StarRating' => 'rating',
        ];
        $properties = [];
        foreach ($questions as $q) {
            $type = $map[$q['type'] ?? ''] ?? 'text';
            $options = collect($q['choices'] ?? $q['options'] ?? [])->map(fn ($o) => is_array($o) ? ($o['label'] ?? $o['value'] ?? '') : $o)->filter()->values()->all();
            $properties[] = $this->block($type, $q['name'] ?? $q['title'] ?? 'שדה', $options, !empty($q['required']));
        }

        return ['title' => $title, 'properties' => $properties];
    }

    private function block(string $type, string $name, array $options = [], bool $required = false): array
    {
        $block = [
            'id' => (string) Str::uuid(),
            'type' => $type,
            'name' => $name !== '' ? $name : 'שדה',
            'hidden' => false,
            'required' => $required,
        ];

        if (in_array($type, ['select', 'multi_select'], true)) {
            $block[$type] = [
                'options' => collect($options)->map(fn ($o) => ['id' => $o, 'name' => $o])->all(),
            ];
        }

        return $block;
    }
}
