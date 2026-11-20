<?php

namespace App\Service\AI\FormChat;

use App\Models\BatchFill\BatchFillList;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;
use App\Services\BatchFill\BatchFillCellNormalizer;
use App\Services\BatchFill\BatchFillEligibility;
use App\Services\BatchFill\BatchFillFields;
use Illuminate\Support\Str;

/**
 * Rows for a form's batch fill list (מילוי מרוכז), read out of a list the
 * owner pasted or dictated in the chat.
 *
 * The model reads the list — who each row is and which value goes on which
 * field. Everything that decides whether a row can go on the list is done
 * here, against the form as it is saved: the ref is resolved to a field batch
 * fill can write, and each value is read exactly as the list will store it
 * (`BatchFillCellNormalizer`), so the card shows what the list will hold.
 *
 * Nothing here saves anything. The rows are a proposal the owner adds to the
 * list, or replaces it with, from the card under the reply. The assistant
 * never creates a response and never sends anything; batch fill itself does
 * that, on the tab, after its own check and confirmation.
 *
 * A payment card number never reaches the card: it is taken out of its row
 * and the card says so. An Israeli identity number is carried when the owner
 * gave one, and the card warns about it.
 */
final class FormChatBatchFillRows
{
    /** Where the prompt and the executor read what batch fill can do on this form. */
    public const PARAM_CONTEXT = 'batch_fill';

    public const UNAVAILABLE = 'batch_fill_unavailable';

    public const INELIGIBLE = 'batch_fill_ineligible';

    public const FORM_NOT_SAVED = 'batch_fill_form_not_saved';

    /**
     * What batch fill is on this form, for the prompt and the executor. The
     * same shape is built by the eval harness from a case's parameters.
     *
     * @return array<string, mixed>
     */
    public static function context(?Form $form, ?Workspace $workspace): array
    {
        if ($form === null) {
            return ['saved' => false];
        }

        $enabled = BatchFillEligibility::deploymentEnabled();
        $available = $enabled && $workspace !== null && PlanPolicy::workspaceHasFeature($workspace, PlanPolicy::BATCH_FILL_FEATURE);
        $blockers = app(BatchFillEligibility::class)->blockers($form);
        $list = BatchFillList::query()->where('form_id', $form->id)->first();

        return [
            'saved' => true,
            'enabled' => $enabled,
            'available' => $available,
            'trial_withheld' => $workspace !== null && in_array(PlanPolicy::BATCH_FILL_FEATURE, PlanPolicy::trialWithheldFeatures($workspace), true),
            'plan' => PlanPolicy::minimumTierForFeature(PlanPolicy::BATCH_FILL_FEATURE) ?? 'lite',
            'eligible' => $blockers === [],
            'blockers' => array_column($blockers, 'code'),
            'list' => $list === null ? null : [
                'version' => $list->version,
                'columns' => $list->columnIds(),
                'rows' => $list->rows()->count(),
            ],
            'max_rows' => (int) config('batch_fill.ai_max_rows', 200),
            'max_list_rows' => (int) config('batch_fill.max_list_rows', 1000),
            'path' => '/forms/' . $form->slug . '/show/batch-fill',
        ];
    }

    /**
     * The prompt's lines about it: whether rows can be prepared on this form
     * at all, and which of its fields a row can fill.
     *
     * @param  array<string, mixed>  $params
     * @param  array<string, array<string, mixed>>  $blocksByRef
     */
    public static function promptListing(array $params, array $blocksByRef): string
    {
        $context = $params[self::PARAM_CONTEXT] ?? null;
        if (! is_array($context) || ($context['saved'] ?? false) !== true) {
            return '- This form has never been saved, so it has no batch fill list yet. Say the list can be built once the owner saves the form; return no rows.';
        }
        if (($context['enabled'] ?? true) !== true) {
            return '- Batch fill is not available on this installation. Do not describe it as something the owner can use, and return no rows.';
        }
        if (($context['available'] ?? false) !== true) {
            return ($context['trial_withheld'] ?? false) === true
                ? '- Batch fill is held back during this owner\'s trial and opens once they subscribe. Say so when it comes up, and return no rows.'
                : '- Batch fill is not part of this owner\'s plan: it comes with the ' . ucfirst((string) ($context['plan'] ?? 'lite')) . ' plan and up. Say so when it comes up, and return no rows.';
        }
        if (($context['eligible'] ?? true) !== true) {
            $reasons = array_map(static fn (string $code): string => match ($code) {
                BatchFillEligibility::SIGNATURE_FIELD => 'it collects a signature',
                BatchFillEligibility::SIGNING_FLOW => 'it runs a signing round',
                BatchFillEligibility::PAYMENT_FIELD => 'it takes a payment',
                BatchFillEligibility::REQUIRED_UPLOAD => 'it requires a file upload',
                BatchFillEligibility::RECORD_MATCHING => 'it updates a matching response instead of creating one',
                default => 'it has a required field a list cannot fill',
            }, (array) ($context['blockers'] ?? []));

            return '- This form cannot be batch filled because ' . implode(', and ', $reasons) . '. Return no rows. Say why in a sentence; when the reason is a signature or a signing round, add that the owner never signs on someone\'s behalf, and that sending the form to each person with "שליחה מרוכזת" is the way to collect their signatures.';
        }

        $writable = [];
        foreach ($blocksByRef as $ref => $block) {
            if (is_array($block) && BatchFillFields::isWritable($block)) {
                $writable[] = sprintf('%s (%s)', $ref, self::inline($block['name'] ?? ''));
            }
        }

        $lines = ['- Batch fill is available on this form. A row can fill only these fields: ' . ($writable === [] ? 'none' : implode(', ', $writable)) . '.'];
        $list = $context['list'] ?? null;
        if (is_array($list)) {
            $columns = [];
            $refsById = [];
            foreach ($blocksByRef as $ref => $block) {
                $refsById[(string) ($block['id'] ?? '')] = $ref;
            }
            foreach ((array) ($list['columns'] ?? []) as $id) {
                if (isset($refsById[$id])) {
                    $columns[] = $refsById[$id];
                }
            }
            $lines[] = sprintf(
                '- The list has %d rows, with these columns: %s. Rows you prepare are added to it, or replace it, when the owner chooses.',
                (int) ($list['rows'] ?? 0),
                $columns === [] ? 'none yet' : implode(', ', $columns),
            );
        } else {
            $lines[] = '- The form has no list yet. The rows you prepare create it, and the fields you fill become its columns.';
        }
        return implode("\n", $lines);
    }

    /**
     * The rows the answer asked for, cleaned into one shape.
     *
     * @return list<list<array{ref: string, value: string}>>
     */
    public static function requested(mixed $raw): array
    {
        $rows = is_array($raw) && is_array($raw['rows'] ?? null) ? $raw['rows'] : [];
        $clean = [];
        foreach (array_values($rows) as $row) {
            $cells = [];
            foreach (is_array($row['cells'] ?? null) ? $row['cells'] : [] as $cell) {
                if (! is_array($cell) || ! is_scalar($cell['ref'] ?? null) || ! is_scalar($cell['value'] ?? null)) {
                    continue;
                }
                $value = trim((string) $cell['value']);
                if ($value === '') {
                    continue;
                }
                $cells[] = ['ref' => trim((string) $cell['ref']), 'value' => $value];
            }
            if ($cells !== []) {
                $clean[] = $cells;
            }
        }

        return $clean;
    }

    /**
     * Resolve the requested rows against the saved form, or say why not.
     *
     * @param  list<list<array{ref: string, value: string}>>  $requested
     * @param  array<string, array<string, mixed>>  $blocksByRef  the editor's blocks by the refs the model was shown
     * @param  array<string, mixed>|null  $published  the saved form (FormChatPrefillLinks::publishedForm)
     * @param  array<string, mixed>  $context  self::context()
     * @return array{proposal: array<string, mixed>|null, limitation: string|null}
     */
    public static function build(array $requested, array $blocksByRef, ?array $published, array $context): array
    {
        if ($requested === []) {
            return ['proposal' => null, 'limitation' => null];
        }
        if ($published === null || ($context['saved'] ?? false) !== true) {
            return ['proposal' => null, 'limitation' => trans('messages.ai_form_chat.batch_fill.form_not_saved')];
        }
        if (($context['enabled'] ?? true) !== true || ($context['available'] ?? false) !== true) {
            return ['proposal' => null, 'limitation' => trans('messages.ai_form_chat.batch_fill.unavailable', [
                'plan' => ucfirst((string) ($context['plan'] ?? 'lite')),
            ])];
        }
        if (($context['eligible'] ?? true) !== true) {
            return ['proposal' => null, 'limitation' => trans('messages.ai_form_chat.batch_fill.ineligible')];
        }

        $saved = [];
        foreach ((array) ($published['properties'] ?? []) as $field) {
            if (is_array($field) && is_scalar($field['id'] ?? null)) {
                $saved[(string) $field['id']] = $field;
            }
        }

        $max = (int) ($context['max_rows'] ?? config('batch_fill.ai_max_rows', 200));
        $notices = [];
        if (count($requested) > $max) {
            $notices[] = ['code' => 'too_many_rows', 'count' => count($requested) - $max, 'max' => $max];
            $requested = array_slice($requested, 0, $max);
        }

        $used = [];
        $rows = [];
        $cardRows = [];
        $sensitive = false;
        $skippedRefs = [];
        foreach ($requested as $index => $cells) {
            $values = [];
            $problems = [];
            foreach ($cells as $cell) {
                $block = $blocksByRef[$cell['ref']] ?? null;
                $id = is_array($block) ? (string) ($block['id'] ?? '') : '';
                $field = $saved[$id] ?? null;
                if ($field === null || ! BatchFillFields::isWritable($field) || ($block['type'] ?? null) !== ($field['type'] ?? null)) {
                    $skippedRefs[$cell['ref']] = is_array($block) ? (string) ($block['name'] ?? $cell['ref']) : $cell['ref'];

                    continue;
                }
                if (array_key_exists($id, $values)) {
                    continue;
                }
                $result = BatchFillCellNormalizer::normalize($field, $cell['value']);
                if ($result['reason'] === BatchFillCellNormalizer::CARD_NUMBER) {
                    $cardRows[] = $index + 1;

                    continue;
                }
                if ($result['empty']) {
                    continue;
                }
                $values[$id] = $result['value'];
                $used[$id] = true;
                if (! $result['ok']) {
                    $problems[$id] = $result['reason'];
                }
                if ($result['sensitive']) {
                    $sensitive = true;
                }
            }
            if ($values !== []) {
                $rows[] = ['key' => (string) Str::uuid(), 'values' => (object) $values, 'problems' => (object) $problems];
            }
        }

        if ($rows === []) {
            return ['proposal' => null, 'limitation' => trans('messages.ai_form_chat.batch_fill.nothing_usable')];
        }

        if ($cardRows !== []) {
            $notices[] = ['code' => 'card_numbers_removed', 'rows' => array_values(array_unique($cardRows))];
        }
        if ($sensitive) {
            $notices[] = ['code' => 'sensitive_values'];
        }
        if ($skippedRefs !== []) {
            $notices[] = ['code' => 'fields_skipped', 'fields' => array_values(array_unique(array_values($skippedRefs)))];
        }

        // Columns in form order: the list's own first, then any field the rows
        // fill that the list does not show yet.
        $list = is_array($context['list'] ?? null) ? $context['list'] : null;
        $listColumns = $list !== null ? array_values(array_filter((array) ($list['columns'] ?? []), 'is_string')) : [];
        $columns = $listColumns;
        foreach (array_keys($saved) as $id) {
            if (isset($used[$id]) && ! in_array($id, $columns, true)) {
                $columns[] = $id;
            }
        }
        $newColumns = array_values(array_diff($columns, $listColumns));

        $listRows = (int) ($list['rows'] ?? 0);
        $maxList = (int) ($context['max_list_rows'] ?? config('batch_fill.max_list_rows', 1000));
        if ($listRows + count($rows) > $maxList) {
            $notices[] = ['code' => 'list_would_overflow', 'max' => $maxList];
        }

        $fields = [];
        foreach ($columns as $id) {
            if (isset($saved[$id])) {
                $fields[] = [
                    'id' => $id,
                    'name' => (string) ($saved[$id]['name'] ?? ''),
                    'type' => (string) ($saved[$id]['type'] ?? ''),
                ];
            }
        }

        return [
            'proposal' => [
                'rows' => $rows,
                'columns' => $columns,
                'new_columns' => $newColumns,
                'fields' => $fields,
                'notices' => $notices,
                'list' => [
                    'exists' => $list !== null,
                    'rows' => $listRows,
                    'version' => (int) ($list['version'] ?? 0),
                    'max_rows' => $maxList,
                ],
                'path' => (string) ($context['path'] ?? ''),
            ],
            'limitation' => null,
        ];
    }

    private static function inline(mixed $value): string
    {
        $text = is_scalar($value) ? trim(preg_replace('/\s+/u', ' ', (string) $value) ?? '') : '';

        return mb_strlen($text) > 60 ? mb_substr($text, 0, 59) . '…' : $text;
    }
}
