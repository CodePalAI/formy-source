<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

use App\Models\Forms\Form;
use App\Service\Forms\FormPageReachability;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Services\Evidence\Core\EvidenceValue;

final class VisibleContent
{
    public function extract(Form $form, array $answers, array $objectRefs = []): array
    {
        $items = [];
        $unreached = array_fill_keys(FormPageReachability::unreachedPropertyIds($form, $answers), true);
        foreach ((array) $form->properties as $field) {
            if (! is_array($field) || FormLogicPropertyResolver::isHidden($field, $answers, $form)) {
                continue;
            }
            $type = (string) ($field['type'] ?? '');
            $id = (string) ($field['id'] ?? '');
            if ($id === '' || isset($unreached[$id]) || $type === 'nf-page-break') {
                continue;
            }
            if (str_starts_with($type, 'nf-')) {
                if (! $this->blockRendersForSigner($field)) {
                    continue;
                }
                $items[] = [
                    'kind' => 'block',
                    'id' => $id,
                    'block_type' => $type,
                    'text' => $this->textFor($field),
                ];
                continue;
            }
            $items[] = [
                'kind' => 'field',
                'id' => $id,
                'field_type' => $type,
                'label' => (string) ($field['name'] ?? $field['label'] ?? ''),
                'value' => $objectRefs[$id] ?? EvidenceValue::normalize($answers[$id] ?? null),
            ];
        }

        return $items;
    }

    private function textFor(array $field): string
    {
        foreach (['content', 'text', 'name'] as $key) {
            if (is_string($field[$key] ?? null)) {
                return trim(strip_tags($field[$key]));
            }
        }

        return '';
    }

    private function blockRendersForSigner(array $field): bool
    {
        return match ((string) ($field['type'] ?? '')) {
            'nf-text' => trim((string) ($field['content'] ?? '')) !== '',
            'nf-code' => false,
            'nf-image' => trim((string) ($field['image_block'] ?? '')) !== '',
            'nf-video' => trim((string) ($field['video_block'] ?? '')) !== '',
            'nf-audio' => trim((string) ($field['audio_block'] ?? '')) !== '',
            default => true,
        };
    }
}
