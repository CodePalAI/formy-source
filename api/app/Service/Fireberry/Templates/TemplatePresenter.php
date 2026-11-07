<?php

namespace App\Service\Fireberry\Templates;

use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\Form;

/**
 * A template as a component draws it: the form's fields in the shape the
 * phone preview needs (never raw HTML — text blocks become plain
 * paragraphs), the mapping with health, and the recommendation rule.
 */
final class TemplatePresenter
{
    private const PREVIEW_TYPES = [
        'text', 'email', 'phone_number', 'url', 'number', 'date', 'select', 'multi_select',
        'checkbox', 'signature', 'nf-text', 'rating', 'scale', 'slider',
    ];

    public function present(FireberryTemplate $template): array
    {
        $form = $template->form;

        return [
            'id' => (int) $template->id,
            'object_type' => (int) $template->object_type,
            'starter_key' => (string) $template->starter_key,
            'enabled' => (bool) $template->enabled,
            'position' => (int) $template->position,
            'title' => (string) ($form?->title ?? ''),
            'form' => $form === null ? null : [
                'id' => (int) $form->id,
                'slug' => (string) $form->slug,
                'visibility' => (string) $form->visibility,
                'submit_button_text' => (string) ($form->submit_button_text ?? ''),
                'color' => (string) ($form->color ?? '#3B82F6'),
                'fields' => $this->fields($form),
            ],
            'mapping' => $template->mapping,
            'mapping_health' => (string) $template->mapping_health,
            'mapping_issues' => $template->mapping_issues ?? [],
            'recommend' => $template->recommend,
            'checked_at' => $template->checked_at?->toIso8601String(),
            'last_used_at' => $template->last_used_at?->toIso8601String(),
        ];
    }

    /**
     * A starter as it will be created on connecting, for the preview a
     * component draws before anyone signs in. The shape matches
     * {@see present()}; `id` is 0 because nothing exists yet.
     *
     * @param array{key:string, object_type:int, position:int, form:array, mapping:array, recommend:array} $starter
     */
    public function presentStarter(array $starter): array
    {
        $form = new Form();
        $form->forceFill([
            'title' => $starter['form']['title'],
            'properties' => $starter['form']['properties'],
            'submit_button_text' => $starter['form']['submit_button_text'] ?? '',
        ]);

        return [
            'id' => 0,
            'object_type' => (int) $starter['object_type'],
            'starter_key' => (string) $starter['key'],
            'enabled' => true,
            'position' => (int) $starter['position'],
            'title' => (string) $starter['form']['title'],
            'form' => [
                'id' => 0,
                'slug' => '',
                'visibility' => 'public',
                'submit_button_text' => (string) ($starter['form']['submit_button_text'] ?? ''),
                'color' => '#3B82F6',
                'fields' => $this->fields($form),
            ],
            'mapping' => $starter['mapping'],
            'mapping_health' => FireberryTemplate::HEALTH_UNKNOWN,
            'mapping_issues' => [],
            'recommend' => $starter['recommend'],
            'checked_at' => null,
            'last_used_at' => null,
        ];
    }

    /** @return list<array<string,mixed>> */
    public function fields(Form $form): array
    {
        $fields = [];

        foreach ((array) $form->properties as $field) {
            if (! is_array($field) || ! isset($field['id']) || ! in_array($field['type'] ?? null, self::PREVIEW_TYPES, true)) {
                continue;
            }

            $item = [
                'id' => (string) $field['id'],
                'type' => (string) $field['type'],
                'name' => mb_substr(trim(strip_tags((string) ($field['name'] ?? ''))), 0, 200),
                'required' => (bool) ($field['required'] ?? false),
                'hidden' => (bool) ($field['hidden'] ?? false),
                'placeholder' => isset($field['placeholder']) ? mb_substr(strip_tags((string) $field['placeholder']), 0, 120) : null,
                'width' => (string) ($field['width'] ?? 'full'),
                'multi_lines' => (bool) ($field['multi_lines'] ?? false),
            ];

            if ($field['type'] === 'nf-text') {
                $item['blocks'] = $this->blocks((string) ($field['content'] ?? ''));
            }

            if (in_array($field['type'], ['select', 'multi_select'], true)) {
                $item['options'] = array_values(array_map(
                    fn ($o) => mb_substr(strip_tags((string) ($o['name'] ?? '')), 0, 120),
                    array_filter((array) ($field[$field['type']]['options'] ?? []), 'is_array'),
                ));
            }

            $fields[] = $item;
        }

        return $fields;
    }

    /**
     * A text block's HTML as plain blocks: headings and paragraphs, tags
     * stripped. The preview renders text, never markup.
     *
     * @return list<array{kind: string, text: string}>
     */
    private function blocks(string $html): array
    {
        $blocks = [];
        preg_match_all('#<(h[1-6]|p|li)[^>]*>(.*?)</\1>#is', $html, $matches, PREG_SET_ORDER);

        foreach ($matches as $match) {
            $text = trim(html_entity_decode(strip_tags($match[2]), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            if ($text === '') {
                continue;
            }
            $blocks[] = ['kind' => str_starts_with(strtolower($match[1]), 'h') ? 'heading' : 'text', 'text' => mb_substr($text, 0, 600)];
        }

        if ($blocks === [] && trim(strip_tags($html)) !== '') {
            $blocks[] = ['kind' => 'text', 'text' => mb_substr(trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8')), 0, 600)];
        }

        return array_slice($blocks, 0, 12);
    }
}
