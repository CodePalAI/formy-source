<?php

namespace App\Service\Fireberry\Send;

use App\Models\Fireberry\FireberryReturn;
use App\Models\Forms\FillLink;

/**
 * A fill link as a Fireberry component lists it: what was sent, to whom,
 * by whom, its live status, and what came back.
 */
final class FillLinkPresenter
{
    public static function present(FillLink $link, ?FireberryReturn $return = null): array
    {
        $ref = (array) ($link->external_ref ?? []);
        $return ??= FireberryReturn::query()->where('fill_link_id', $link->id)->first();

        return [
            'id' => (string) $link->id,
            'template_id' => isset($ref['template_id']) ? (int) $ref['template_id'] : null,
            'title' => (string) ($link->form?->title ?? ''),
            'channel' => (string) $link->channel,
            'status' => $link->effectiveStatus(),
            'is_test' => (bool) $link->is_test,
            'recipient_name' => $link->recipient_name,
            'sent_by' => $link->sent_by_name,
            'created_at' => $link->created_at?->toIso8601String(),
            'sent_at' => $link->sent_at?->toIso8601String(),
            'opened_at' => $link->first_opened_at?->toIso8601String(),
            'completed_at' => $link->completed_at?->toIso8601String(),
            'expires_at' => $link->expires_at?->toIso8601String(),
            'reminder_count' => (int) $link->reminder_count,
            'record' => [
                'object_type' => isset($ref['object_type']) ? (int) $ref['object_type'] : null,
                'record_id' => $ref['record_id'] ?? null,
                'label' => $ref['label'] ?? null,
            ],
            'return' => $return === null ? null : self::presentReturn($return),
        ];
    }

    public static function presentReturn(FireberryReturn $return): array
    {
        $fields = [];
        $conflicts = 0;
        $filled = 0;

        foreach ((array) $return->targets as $target) {
            foreach ((array) ($target['fields'] ?? []) as $field) {
                $action = $field['action'] ?? 'pending';
                $conflicts += $action === 'conflict' && empty($field['decision']) ? 1 : 0;
                $filled += $action === 'filled' ? 1 : 0;
                $fields[] = [
                    'target' => $target['target'] ?? 'self',
                    'object_type' => (int) ($target['object_type'] ?? 0),
                    'record_id' => $target['record_id'] ?? null,
                    'fb_field' => $field['fb_field'] ?? null,
                    'fb_type' => $field['fb_type'] ?? 'text',
                    'label' => $field['label'] ?? null,
                    'value' => $field['value'] ?? null,
                    'display' => $field['display'] ?? null,
                    'old' => $field['old'] ?? null,
                    'action' => $action,
                    'decision' => $field['decision'] ?? null,
                ];
            }
        }

        return [
            'id' => (int) $return->id,
            'status' => (string) $return->status,
            'mode' => $return->mode,
            'file_status' => (string) $return->file_status,
            'note_status' => (string) $return->note_status,
            'filled' => $filled,
            'open_conflicts' => $conflicts,
            'fields' => $fields,
            'applied_at' => $return->applied_at?->toIso8601String(),
            'last_error' => $return->last_error,
        ];
    }
}
