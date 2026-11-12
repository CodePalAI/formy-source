<?php

namespace App\Service\AI\FormChat;

use App\Service\AI\Documents\DocumentUnit;
use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use Illuminate\Support\Str;

/**
 * A whole attached form, brought into the form being edited in chat.
 *
 * The chat answer only says that an import is wanted and where it goes. The
 * questions themselves are read by the document reader - the same one that
 * builds a new form from an upload, reading a long file in parts - and arrive
 * here as blocks. This class turns them into ordinary `add` operations, so the
 * chat editor sanitizes, places, validates and reports them exactly as it does
 * the blocks the model writes, and one undo takes the whole import back.
 */
final class FormChatDocumentImport
{
    /**
     * The names the editor gives a form nobody has named yet. An import into a
     * form still carrying one takes the document's own title.
     */
    private const DEFAULT_TITLES = ['', 'טופס חדש', 'טופס ללא שם', 'new form', 'untitled form'];

    /**
     * The refs the transcribed blocks must not reuse: those the model sees for
     * the blocks already in the form, and those its own operations add.
     *
     * @param  array<string, array>  $blocksByRef
     * @param  array<int, mixed>  $operations
     * @return array<string, true>
     */
    public static function takenRefs(array $blocksByRef, array $operations): array
    {
        $taken = [];

        foreach (array_keys($blocksByRef) as $ref) {
            $taken[self::normalizeRef((string) $ref)] = true;
        }

        foreach ($operations as $operation) {
            if (! is_array($operation) || ! is_array($operation['block'] ?? null)) {
                continue;
            }

            $ref = $operation['block']['core']['ref'] ?? $operation['block']['ref'] ?? null;
            if (is_string($ref) && self::normalizeRef($ref) !== '') {
                $taken[self::normalizeRef($ref)] = true;
            }
        }

        unset($taken['']);

        return $taken;
    }

    /**
     * One `add` per transcribed block, in document order.
     *
     * Placed after `$afterRef` when it names a block in the form, and at the
     * end otherwise: a ref the model made up would refuse every question in
     * the document as an invalid anchor. A block the same turn deletes is no
     * place either - "replace this section with the file" deletes the section
     * and may name it as the place - so the questions go after the nearest
     * block before it that stays.
     *
     * A setting the plan does not include is taken off the question rather
     * than costing it: the editor refuses a block the model asked to add with
     * one, but a transcribed question is the author's, and generation keeps it
     * too, without the setting.
     *
     * @param  list<array<string, mixed>>  $blocks
     * @param  array<string, array>  $blocksByRef  the form's blocks, in order
     * @param  list<string>  $blockedFlags
     * @param  array<int, mixed>  $turnOperations  the operations the answer carries besides the import
     * @return list<array<string, mixed>>
     */
    public static function operations(array $blocks, ?string $afterRef, array $blocksByRef, array $blockedFlags = [], array $turnOperations = []): array
    {
        $anchor = self::anchor($afterRef, $blocksByRef, $turnOperations);

        return array_map(static function (array $block) use ($anchor, $blockedFlags): array {
            foreach ($blockedFlags as $flag) {
                unset($block[$flag]);
                if (is_array($block['core'] ?? null)) {
                    unset($block['core'][$flag]);
                }
            }

            return [
                'action' => FormChatOperationSchemas::ACTION_ADD,
                'after_ref' => $anchor,
                'block' => $block,
                FormChatEditor::IMPORTED => true,
            ];
        }, array_values(array_filter($blocks, 'is_array')));
    }

    /**
     * Whether the form still carries the name the editor gave it.
     */
    public static function hasDefaultTitle(string $title): bool
    {
        return in_array(mb_strtolower(trim($title)), self::DEFAULT_TITLES, true);
    }

    /**
     * The document's title, when it may replace the form's.
     */
    public static function titleFor(?string $documentTitle, string $currentTitle): ?string
    {
        if (! self::hasDefaultTitle($currentTitle) || $documentTitle === null) {
            return null;
        }

        $title = trim($documentTitle);

        return $title === '' || HebrewUserCopyGuard::isUntranslatedEnglish($title) ? null : $title;
    }

    /**
     * What the reading could not cover, one sentence per gap, for the owner.
     *
     * A page read only up to a point is named with the last question read
     * from it, so the owner knows where the missing questions start.
     *
     * @param  array{missing?: list<array<string, mixed>>}|null  $report
     * @return list<string>
     */
    public static function gapLimitations(?array $report): array
    {
        $lines = [];

        foreach (is_array($report['missing'] ?? null) ? $report['missing'] : [] as $gap) {
            if (! is_array($gap)) {
                continue;
            }

            $from = (int) ($gap['from'] ?? 0);
            $to = (int) ($gap['to'] ?? $from);
            $range = $from === $to ? (string) $from : "{$from}–{$to}";
            $after = trim((string) ($gap['after'] ?? ''));
            $replace = [
                'range' => $range,
                'name' => (string) ($gap['name'] ?? ''),
                'of' => (int) ($gap['of'] ?? $to),
                'read' => max(0, $from - 1),
                'max' => (int) config('services.openai.document_reading.max_pages', 40),
                'after' => $after,
            ];

            $pageLimit = ($gap['reason'] ?? null) === 'page_limit';
            $partial = ($gap['reason'] ?? null) === 'partial' && $after !== '';
            $key = match ($gap['kind'] ?? null) {
                DocumentUnit::PAGE => match (true) {
                    $pageLimit && $from <= 1 => 'import_file_over_page_limit',
                    $pageLimit => 'import_page_limit',
                    $partial => $from === $to ? 'import_partial_page' : 'import_partial_pages',
                    $from === $to => 'import_missing_page',
                    default => 'import_missing_pages',
                },
                DocumentUnit::SLICE, DocumentUnit::TEXT => match (true) {
                    $partial => $from === $to ? 'import_partial_part' : 'import_partial_parts',
                    default => $from === $to ? 'import_missing_part' : 'import_missing_parts',
                },
                default => match (true) {
                    $pageLimit => 'import_file_over_page_limit',
                    $partial => 'import_partial_file',
                    default => 'import_missing_file',
                },
            };

            $lines[] = trans("messages.ai_form_chat.{$key}", $replace);
        }

        return $lines;
    }

    /**
     * What the owner is told about the import once the turn has run.
     *
     * `imported` counts questions. Headings, text and page breaks are copied
     * too, but an owner counts their form in questions, and so does the plan.
     * The field count is of the form as the turn left it, because that is what
     * the plan will be asked to save.
     *
     * @param  array<string, mixed>  $result  the executor's result
     * @param  array<int, array>  $before  the form's blocks before the turn
     * @param  array<int, mixed>  $operations  the answer's operations, imported ones included
     * @return array{imported: int, fields: int, limit: ?int, over_limit: bool, pages_read: ?int, pages_total: ?int}
     */
    public static function receipt(array $result, array $before, array $operations, ?int $limit, ?array $report): array
    {
        $imported = 0;
        foreach (is_array($result['outcomes'] ?? null) ? $result['outcomes'] : [] as $outcome) {
            // Only the block editor's own outcomes number the answer's
            // operations. Logic, settings and notification outcomes number
            // their own lists, and an index of theirs would count whichever
            // imported question happens to share it.
            if (($outcome['action'] ?? null) !== FormChatOperationSchemas::ACTION_ADD) {
                continue;
            }

            $operation = $operations[$outcome['operation_index'] ?? -1] ?? null;
            if (($outcome['status'] ?? null) === 'applied' && is_array($operation)
                && ($operation[FormChatEditor::IMPORTED] ?? false) === true
                && ! str_starts_with((string) ($operation['block']['type'] ?? $operation['block']['core']['type'] ?? ''), 'nf-')) {
                $imported++;
            }
        }

        $fields = FormChatEditor::fieldCount(is_array($result['properties'] ?? null) ? $result['properties'] : $before);

        return [
            'imported' => $imported,
            'fields' => $fields,
            'limit' => $limit,
            'over_limit' => $imported > 0 && $limit !== null && $fields > $limit,
            'pages_read' => is_int($report['pages_read'] ?? null) ? $report['pages_read'] : null,
            'pages_total' => is_int($report['pages_total'] ?? null) ? $report['pages_total'] : null,
        ];
    }

    /**
     * The block the transcribed questions go after, or null for the end.
     *
     * @param  array<string, array>  $blocksByRef  the form's blocks, in order
     * @param  array<int, mixed>  $turnOperations
     */
    private static function anchor(?string $afterRef, array $blocksByRef, array $turnOperations): ?string
    {
        $refs = array_keys($blocksByRef);
        $position = $afterRef === null ? false : array_search(Str::snake(trim($afterRef)), $refs, true);
        if ($position === false) {
            return null;
        }

        $deleted = [];
        foreach ($turnOperations as $operation) {
            if (is_array($operation) && ($operation['action'] ?? null) === FormChatOperationSchemas::ACTION_DELETE
                && is_string($operation['ref'] ?? null)) {
                $deleted[Str::snake(trim($operation['ref']))] = true;
            }
        }

        if (! isset($deleted[$refs[$position]])) {
            return $afterRef;
        }

        for ($index = $position - 1; $index >= 0; $index--) {
            if (! isset($deleted[$refs[$index]])) {
                return $refs[$index];
            }
        }

        return null;
    }

    /**
     * A ref as `GenerateFormPrompt` compares them when it renames a clash.
     */
    private static function normalizeRef(string $ref): string
    {
        return Str::snake(preg_replace('/[^A-Za-z0-9_ ]/', '', $ref) ?? '');
    }
}
