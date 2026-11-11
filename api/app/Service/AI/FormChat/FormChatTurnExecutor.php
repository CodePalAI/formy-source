<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;
use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use Closure;
use Illuminate\Support\Facades\Log;

/**
 * The shared execution path for queued turns and behavioral evals. It prepares
 * an editor result; neither model output nor this service persists a form.
 */
final class FormChatTurnExecutor
{
    /**
     * @param Closure|null $applyNotifications carries out the turn's notification work
     *        against the saved form, given the raw operations, the turn's ref map and its
     *        finished block list. Null when there is no saved form to act on — a turn on a
     *        form the author has not saved yet, or an eval with no database behind it.
     * @param array|null $publishedForm the form as it is saved — see
     *        {@see FormChatPrefillLinks::publishedForm()} — which personal links are built
     *        from. Null when it has never been saved.
     */
    public function execute(
        array $structure,
        array $answer,
        array $params,
        Closure $generateLogic,
        ?Closure $applyNotifications = null,
        ?array $publishedForm = null,
        ?Form $savedForm = null,
    ): array {
        $properties = array_values($structure['properties'] ?? []);
        $intent = $answer['intent'];
        $requestedLinks = FormChatPrefillLinks::requested($answer[FormChatOperationSchemas::PREFILL_LINKS] ?? []);
        $requestedRows = FormChatBatchFillRows::requested($answer[FormChatOperationSchemas::BATCH_FILL_ROWS] ?? null);
        // A link changes nothing in the form, so it is prepared whether the
        // model filed the turn as an instruction or as a question — but only
        // the link and the locks asked for with it. Any other change in an
        // answer is still the conflict it always was. A turn the owner asked
        // only to plan prepares nothing.
        $linksAllowed = $intent !== 'plan';
        // Rows for the batch fill list are the same kind of deliverable: they
        // change nothing in the form, and nothing is saved until the owner
        // adds them from the card.
        $answerWithLinks = $intent === 'answer' && ($requestedLinks !== [] || $requestedRows !== []);
        if ($answerWithLinks) {
            // What the model wrote is the explanation that goes with the link.
            $answer['answer'] = is_string($answer['answer'] ?? null) && trim($answer['answer']) !== ''
                ? $answer['answer']
                : $answer['summary'];
        }
        $limitations = self::limitations($answer['limitations'] ?? []);
        $intentConflict = $intent !== 'edit' && ($answer['operations'] !== []
            || ! empty($answer['form_title']) || ! empty($answer['form_operations'])
            || ! empty($answer['settings_operations'])
            || ! empty($answer['notification_operations'])
            || ! empty($answer['needs_conditional_logic'])
            || (! $linksAllowed && ($requestedLinks !== [] || $requestedRows !== [])));
        $operations = $intentConflict ? [] : $answer['operations'];
        $importing = ! $intentConflict && is_array($answer[FormChatOperationSchemas::DOCUMENT_IMPORT] ?? null);

        // Links are built before any edit runs, from the form as it is saved:
        // that is the form a link opens, whatever the editor now holds.
        $blocksByRef = FormChatEditor::mapRefs($properties);
        // Folded here as well as in the editor, so the operations every later
        // step numbers — the locks a link asks for among them — are the ones
        // the editor applies.
        $operations = FormChatFieldSettings::foldIntoUpdates($operations, $blocksByRef);
        $links = FormChatPrefillLinks::build($linksAllowed ? $requestedLinks : [], $blocksByRef, $operations, $publishedForm);
        $batchFill = FormChatBatchFillRows::build(
            $linksAllowed ? $requestedRows : [],
            $blocksByRef,
            $publishedForm,
            is_array($params[FormChatBatchFillRows::PARAM_CONTEXT] ?? null) ? $params[FormChatBatchFillRows::PARAM_CONTEXT] : [],
        );
        if ($batchFill['limitation'] !== null) {
            $limitations = self::limitations([...$limitations, $batchFill['limitation']]);
        }
        [$operations, $defaultOutcomes] = FormChatPrefillLinks::guardDefaults($operations, $links, $blocksByRef);
        [$operations, $lockIndexes, $lockOutcomes] = FormChatPrefillLinks::withLocks($operations, $links['lock_refs'], $blocksByRef);

        $editor = new FormChatEditor();
        $edit = $editor->apply($properties, $operations, self::carriesImport($operations)
            // An import is the author's own form, and the plan's field cap is
            // enforced where it is saved, with the count in front of them -
            // not here, where it would silently undo every question it read.
            ? array_diff_key($params, ['field_limit' => true])
            : $params);
        $imported = self::importedIds($edit['outcomes'], $operations);

        // An owner who asked to replace their form with a file gets the
        // deletions and the import in one answer. When the file brought
        // nothing in - it could not be read, it was empty, or every question
        // was refused - carrying out the deletions alone would empty the form
        // they meant to replace. The turn is run again without them, and
        // without the import, so the rest of what was asked still happens.
        $keptForImport = $importing && $imported === [] && self::deletedAny($edit['outcomes']);
        if ($keptForImport) {
            $operations = array_filter(
                $operations,
                static fn (mixed $operation): bool => ! is_array($operation)
                    || (($operation['action'] ?? null) !== FormChatOperationSchemas::ACTION_DELETE
                        && ($operation[FormChatEditor::IMPORTED] ?? false) !== true),
            );
            $editor = new FormChatEditor();
            $edit = $editor->apply($properties, $operations, $params);
            array_unshift($limitations, trans('messages.ai_form_chat.import_kept_blocks'));
            $limitations = self::limitations($limitations);
        }

        if ($intentConflict) {
            $edit['outcomes'][] = self::outcome('intent', 'rejected', 'intent_conflict');
        }

        if (! $intentConflict && ($answer['needs_conditional_logic'] ?? false)) {
            try {
                $logic = $editor->applyLogic($edit['properties'], $generateLogic($edit['properties']), $params);
                $edit = [
                    'properties' => $logic['properties'],
                    'changes' => array_merge($edit['changes'], $logic['changes']),
                    'outcomes' => array_merge($edit['outcomes'], $logic['outcomes']),
                ];
            } catch (\Exception $exception) {
                Log::warning('AI chat conditional logic generation failed', ['exception_class' => $exception::class]);
                $edit['outcomes'][] = self::outcome('logic', 'rejected', 'conditional_logic_failed');
            }
        }

        $edit = FormChatEditor::reconcile($properties, $edit);
        $validation = FormChatOutputValidator::validate($properties, $edit['properties'], $params);
        if (! $validation['valid'] && ! $intentConflict) {
            $edit = self::withoutInvalidImports($properties, $edit, $imported, $params);
            $validation = FormChatOutputValidator::validate($properties, $edit['properties'], $params);
        }
        if (! $validation['valid']) {
            $edit = self::rolledBack($properties, $edit, 'invalid_form');
        }

        // The guard above strips a recipient's value out of every default it
        // can see. This is the check that it saw them all: whatever stage
        // wrote it, a finished form whose default now holds a value from one
        // of this turn's links is not handed to the editor.
        if (FormChatPrefillLinks::leakedDefaults($properties, $edit['properties'], $links['recipient_values'])) {
            $edit = self::rolledBack($properties, $edit, FormChatPrefillLinks::RECIPIENT_VALUE_NOT_DEFAULT);
        }

        // Resolved after the block validation above, and deliberately outside
        // it. A settings change is independent of the block list — a colour is
        // still a legal colour when an unrelated operation produced a form that
        // will not validate — and rolling one back because of the other would
        // discard work the owner asked for over a failure it had no part in.
        $settings = (new FormChatSettingsEditor())->apply(
            is_array($structure['settings'] ?? null) ? $structure['settings'] : [],
            $intentConflict ? [] : ($answer['settings_operations'] ?? []),
            $params,
        );
        $edit['changes'] = array_merge($edit['changes'], $settings['changes']);
        $edit['outcomes'] = array_merge($edit['outcomes'], $settings['outcomes']);

        // Notifications are resolved against the block list this turn produced,
        // not the one it started from: "add an email question and confirm to
        // it" is one sentence, and the question it names exists only after the
        // edit above has run.
        $notifications = self::applyNotifications(
            $intentConflict ? [] : ($answer['notification_operations'] ?? []),
            $editor->refMap(),
            self::blocksById($edit['properties']),
            $applyNotifications,
        );
        $edit['changes'] = array_merge($edit['changes'], $notifications['changes']);
        $edit['outcomes'] = array_merge($edit['outcomes'], $notifications['outcomes']);

        $proposals = $intentConflict ? [] : FormChatEditor::proposals($answer['form_operations'] ?? [], $params);
        // A round is read against the saved form — the one its confirmation
        // writes to — and against the editor's refs, which are the ones the
        // model names its email question by.
        $signing = $intentConflict
            ? ['proposals' => [], 'outcomes' => []]
            : FormChatSigningRound::propose($answer['form_operations'] ?? [], $params, $blocksByRef, $operations, $publishedForm);
        // A connection and the form's lifecycle are requested the same way:
        // nothing here saves them, the owner's confirmation does.
        $connections = $intentConflict
            ? ['proposals' => [], 'outcomes' => []]
            : FormChatConnections::propose($answer['form_operations'] ?? [], $params);
        $lifecycle = $intentConflict
            ? ['proposals' => [], 'outcomes' => []]
            : FormChatLifecycle::propose($answer['form_operations'] ?? [], $params);
        $numbering = $intentConflict
            ? ['proposals' => [], 'outcomes' => []]
            : FormChatNumbering::propose($answer['form_operations'] ?? [], $params, $edit['properties'], $editor->refMap(), $savedForm);
        $proposals = [...$proposals, ...$signing['proposals'], ...$connections['proposals'], ...$lifecycle['proposals'], ...$numbering['proposals']];
        $touched = ! FormChatResult::same($properties, $edit['properties']);
        $rename = FormChatEditor::renameOutcome(
            $intentConflict ? null : ($answer['form_title'] ?? null),
            ['form_title' => (string) ($structure['title'] ?? '')],
        );
        if ($rename['change'] !== null) {
            $edit['changes'][] = $rename['change'];
            $edit['outcomes'][] = array_replace(
                self::outcome(
                    'rename',
                    $rename['applied'] !== null ? 'applied' : 'rejected',
                    $rename['applied'] !== null ? null : 'rename_too_long',
                ),
                ['name' => $rename['change']['name'], 'changed_keys' => $rename['applied'] !== null ? ['title'] : []],
            );
        }

        // How each requested lock ended: applied, already in place, or refused
        // — read off the editor's own outcomes before any other stage's join
        // them, since those number their own lists.
        $lockStatus = [];
        foreach ($edit['outcomes'] as $outcome) {
            $ref = array_search($outcome['operation_index'] ?? null, $lockIndexes, true);
            if ($ref !== false && ($outcome['action'] ?? null) === FormChatOperationSchemas::ACTION_UPDATE) {
                $lockStatus[$ref] = $outcome['status'];
            }
        }
        $prefill = FormChatPrefillLinks::finish($links, $edit['properties'], $lockStatus, $publishedForm);
        $edit['outcomes'] = array_merge(
            $edit['outcomes'], $defaultOutcomes, $lockOutcomes, $links['outcomes'],
            $signing['outcomes'], $connections['outcomes'], $lifecycle['outcomes'], $numbering['outcomes'],
        );

        $execution = FormChatResult::execution(
            $edit['outcomes'],
            $touched || $rename['applied'] !== null || $settings['settings'] !== []
                || $notifications['changes'] !== [],
            $proposals !== [],
            $intent,
            $limitations,
            $prefill['links'] !== [],
            $batchFill['proposal'] !== null,
        );
        $execution['validation'] = ! $validation['valid'] ? 'rejected'
            : ($validation['preexisting_errors'] ? 'preexisting_errors' : 'passed');

        return [
            'summary' => FormChatResult::summary($execution, $answer['summary'], $intent, [
                'recipients' => implode(', ', array_column($prefill['links'], 'recipient')),
                'count' => (string) count($batchFill['proposal']['rows'] ?? []),
            ]),
            'answer' => $intent === 'edit' || $answerWithLinks ? ($answer['answer'] ?? null) : null,
            'open_page' => $answer['open_page'] ?? null,
            'execution' => $execution,
            'outcomes' => $edit['outcomes'],
            'limitations' => $limitations,
            'properties' => $touched ? $edit['properties'] : null,
            'form_title' => $rename['applied'],
            // A patch, not a form. Empty when the turn changed no setting, so
            // the client can tell "nothing to merge" from "merge these zeroes".
            'settings' => $settings['settings'],
            // Already saved, so this is a receipt rather than a patch: the
            // client refreshes the notification list it holds instead of
            // merging anything into the form.
            'notifications' => $notifications['changes'],
            'changes' => $edit['changes'],
            'proposals' => $proposals,
            // Deliverables rather than changes: nothing here is applied to the
            // form, and nothing is sent anywhere. The owner copies each link.
            'prefill_links' => $prefill['links'],
            'prefill_notices' => $prefill['notices'],
            // Rows for the batch fill list, proposed and not saved: the owner
            // adds them to the list, or replaces it with them, from the card.
            'batch_fill' => $batchFill['proposal'],
            'follow_ups' => FormChatOperationSchemas::sanitize($answer['follow_ups'] ?? []),
        ];
    }

    /**
     * Withhold every block change the turn made, keeping its outcomes honest.
     *
     * Settings, notifications and links are resolved independently and are
     * not affected; only what this turn did to the block list is undone, and
     * each operation that had been applied is reported as refused for `$reason`.
     */
    private static function rolledBack(array $before, array $edit, string $reason): array
    {
        $edit['properties'] = $before;
        $edit['changes'] = array_values(array_filter(
            $edit['changes'],
            static fn (array $change): bool => ! FormChatEditor::touchedTheForm([$change]),
        ));
        foreach ($edit['outcomes'] as &$outcome) {
            if ($outcome['status'] === 'applied') {
                $outcome['status'] = 'rejected';
                $outcome['reason'] = $reason;
                $outcome['changed_keys'] = [];
            }
        }
        unset($outcome);

        return $edit;
    }

    /**
     * Drop the transcribed blocks that fail validation, rather than the turn.
     *
     * A turn is validated whole and rolled back whole, which is right for an
     * edit the model wrote: one invalid block means the answer was wrong. An
     * imported form is forty questions read off somebody's document, and
     * losing all of them over one malformed total would hand the owner an
     * empty form for the one request they could not have made smaller. So the
     * imported blocks the validator names are left out, each reported as not
     * done, and the rest of the form stands. Removing a block can leave a
     * formula elsewhere pointing at nothing, so the check runs again.
     *
     * An import that would lose every question is not partly done, and the
     * turn is left to be rolled back whole instead: whatever it deleted to
     * make room for the file comes back with it.
     *
     * @param  array<string, true>  $imported  the ids of the blocks the turn transcribed
     */
    private static function withoutInvalidImports(array $before, array $edit, array $imported, array $params): array
    {
        if ($imported === []) {
            return $edit;
        }

        $properties = $edit['properties'];
        $dropped = [];
        for ($round = 0; $round < 3 && $imported !== []; $round++) {
            $failing = array_intersect_key(
                array_flip(FormChatOutputValidator::blocksWithNewErrors($before, $properties, $params)),
                $imported,
            );
            if ($failing === []) {
                break;
            }

            $properties = array_values(array_filter(
                $properties,
                static fn (array $block): bool => ! isset($failing[$block['id'] ?? '']),
            ));
            $dropped += $failing;
            $imported = array_diff_key($imported, $failing);
        }

        if ($dropped === [] || $imported === []) {
            return $edit;
        }

        $edit['properties'] = $properties;
        foreach ($edit['outcomes'] as &$outcome) {
            if ($outcome['status'] === 'applied' && isset($dropped[$outcome['id'] ?? ''])) {
                $outcome['status'] = 'rejected';
                $outcome['reason'] = 'invalid_block';
                $outcome['changed_keys'] = [];
            }
        }
        unset($outcome);

        return FormChatEditor::reconcile($before, $edit);
    }

    /**
     * Whether the operations carry questions transcribed from a document.
     *
     * @param  array<int, mixed>  $operations
     */
    private static function carriesImport(array $operations): bool
    {
        foreach ($operations as $operation) {
            if (is_array($operation) && ($operation[FormChatEditor::IMPORTED] ?? false) === true) {
                return true;
            }
        }

        return false;
    }

    /**
     * The blocks the turn transcribed from a document and added, by id.
     *
     * Read off the block editor's own outcomes, before the logic, settings
     * and notification stages add theirs. Those number their own lists, so
     * their `operation_index` says nothing about the answer's operations: a
     * logic rule's index would name whichever imported question happens to
     * share it, and mark the block the rule is on as transcribed.
     *
     * @param  array<int, array>  $outcomes  the outcomes of {@see FormChatEditor::apply()}
     * @param  array<int, mixed>  $operations
     * @return array<string, true>
     */
    private static function importedIds(array $outcomes, array $operations): array
    {
        $ids = [];
        foreach ($outcomes as $outcome) {
            $operation = $operations[$outcome['operation_index'] ?? -1] ?? null;
            if ($outcome['status'] === 'applied'
                && ($outcome['action'] ?? null) === FormChatOperationSchemas::ACTION_ADD
                && is_string($outcome['id'] ?? null)
                && is_array($operation) && ($operation[FormChatEditor::IMPORTED] ?? false) === true) {
                $ids[$outcome['id']] = true;
            }
        }

        return $ids;
    }

    /**
     * @param  array<int, array>  $outcomes  the outcomes of {@see FormChatEditor::apply()}
     */
    private static function deletedAny(array $outcomes): bool
    {
        foreach ($outcomes as $outcome) {
            if ($outcome['status'] === 'applied' && ($outcome['action'] ?? null) === FormChatOperationSchemas::ACTION_DELETE) {
                return true;
            }
        }

        return false;
    }

    /**
     * The turn's notification work, or a clean refusal when it cannot be done.
     *
     * A turn with no saved form behind it is the ordinary case for a form being
     * built for the first time, and it is reported rather than silently
     * dropped: the owner asked for a notification, none was created, and the
     * summary would otherwise say one was.
     *
     * @return array{changes: array<int, array>, outcomes: array<int, array>}
     */
    private static function applyNotifications(mixed $operations, array $idByRef, array $blocksById, ?Closure $apply): array
    {
        if (! is_array($operations) || $operations === []) {
            return ['changes' => [], 'outcomes' => []];
        }

        if ($apply === null) {
            return [
                'changes' => [],
                'outcomes' => array_map(
                    static fn (int $index): array => array_replace(
                        self::outcome('notification', 'rejected', 'form_not_saved'),
                        ['operation_index' => $index],
                    ),
                    array_keys(array_values($operations)),
                ),
            ];
        }

        return $apply(array_values($operations), $idByRef, $blocksById);
    }

    /**
     * @param  array<int, array> $properties
     * @return array<string, array>
     */
    private static function blocksById(array $properties): array
    {
        $byId = [];

        foreach ($properties as $block) {
            if (is_array($block) && is_string($block['id'] ?? null) && $block['id'] !== '') {
                $byId[$block['id']] = $block;
            }
        }

        return $byId;
    }

    private static function limitations(mixed $values): array
    {
        return array_slice(array_values(array_filter(
            is_array($values) ? $values : [],
            static fn (mixed $value): bool => is_string($value) && trim($value) !== ''
                && mb_strlen($value) <= 1000 && ! HebrewUserCopyGuard::isUntranslatedEnglish($value),
        )), 0, 5);
    }

    private static function outcome(string $action, string $status, ?string $reason): array
    {
        return [
            'operation_index' => null, 'action' => $action, 'ref' => null, 'status' => $status,
            'reason' => $reason, 'id' => null, 'name' => '', 'changed_keys' => [],
        ];
    }
}
