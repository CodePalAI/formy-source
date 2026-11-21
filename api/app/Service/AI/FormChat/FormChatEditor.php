<?php

namespace App\Service\AI\FormChat;

use App\Service\AI\AiRichText;
use App\Service\AI\Prompts\Form\FocusedFormOptimizer;
use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\AI\Prompts\Form\PresentationRules;
use App\Service\AI\Prompts\Form\UnsupportedPaymentClaimSanitizer;
use Illuminate\Support\Str;
use App\Service\Forms\RepeaterSchema;

/**
 * Formy: turns the operations a chat turn produced into the form's next block
 * list.
 *
 * The contract this class exists to keep is narrow and load-bearing: **a block
 * nobody named comes out byte-identical**. Every answer ever submitted is
 * stored under its block's uuid, and the editor's undo history diffs the block
 * list, so a pass that "tidied" untouched blocks would both orphan responses
 * and make every AI turn look like it rewrote the whole form.
 *
 * Only blocks an operation names are sanitized, and an `update` is merged over
 * the block it replaces rather than swapping it, so settings the response
 * schema does not model — conditional `logic`, above all — survive an edit to
 * a neighbouring setting.
 */
class FormChatEditor
{
    /** Prefix of the synthetic refs handed to the model in place of uuids. */
    public const REF_PREFIX = 'b';

    /**
     * Marks an `add` built from a transcribed document rather than written by
     * the model.
     *
     * Such an operation is placed after the last imported block that landed,
     * and after its own `after_ref` only when none has. Chaining each block to
     * the ref of the one before it would let a single refused question - a
     * type the plan withholds, say - take every question after it down with it
     * as an invalid anchor.
     */
    public const IMPORTED = 'imported';

    /**
     * The form title column is a `string`, so 255 is the hard ceiling. Named
     * here because a rename is accepted or dropped against it.
     */
    public const MAX_TITLE_LENGTH = 255;

    public const CHANGE_RENAMED = 'renamed';

    /**
     * A rename that was asked for and then thrown away for being longer than
     * the column. Reported rather than dropped in silence: the summary is
     * written by the model before anything is applied, so a turn whose rename
     * vanished on the way in would still say the form was renamed. Announcing
     * a change that did not happen is the failure this area exists to stop,
     * and it does not stop being one because the cause was a length check.
     */
    public const CHANGE_RENAME_TOO_LONG = 'rename_too_long';

    public const CHANGE_ADDED = 'added';
    public const CHANGE_UPDATED = 'updated';
    public const CHANGE_REMOVED = 'removed';
    public const CHANGE_MOVED = 'moved';
    public const CHANGE_LOGIC = 'logic';

    /**
     * A change to the form around the block list — its branding, its thank-you
     * page, how it behaves while being filled.
     *
     * It carries no block id because it belongs to no block, and its
     * `changed_keys` name the settings rather than a field's properties. The
     * transcript renders it as one row per operation, so "make it gold and
     * sharp-cornered" reads as a single line about the form's look instead of
     * one line per setting.
     */
    public const CHANGE_SETTINGS = 'settings';

    /**
     * A change to one of the emails the form sends when it is submitted.
     *
     * Unlike every other entry in this list it describes work that is *already
     * saved* — an integration is a database row, not part of the unsaved form
     * the undo step restores. The transcript renders it with that said plainly,
     * because a change that survives an undo the owner has just clicked is the
     * one kind of change they must not be allowed to assume away.
     */
    public const CHANGE_NOTIFICATIONS = 'notifications';

    /**
     * An operation that named a block the owner locked, and was refused.
     *
     * Reported rather than dropped in silence. A turn that quietly does four of
     * the five things it was asked to teaches the owner to re-read the whole
     * form after every message, which is the habit the lock exists to remove.
     */
    public const CHANGE_REFUSED = 'refused';

    /**
     * Settings the response schema cannot express, carried over from the block
     * an `update` replaces. Without this, asking to rename a field would drop
     * the conditional rule that decides whether it is shown at all.
     */
    private const PRESERVED_KEYS = [
        'logic',
    ];

    /**
     * The form as it was handed over, keyed by the ref the model was shown.
     * Held for the length of one `apply()` so an update can be checked against
     * the block it claims to replace.
     *
     * @var array<string, array>
     */
    private array $blocksByRef = [];

    private array $rejections = [];

    /**
     * ref => block id for the last `apply()`, covering the blocks this turn
     * created as well as the ones it found.
     *
     * Kept because one thing outside the block list needs it: a notification
     * addressed to an email question names that question by ref, and the
     * question is routinely the one the same turn just added. Rebuilding the
     * map from the finished form would not resolve it — positional refs shift
     * the moment a block is inserted, so `b3` after the edit is not the `b3`
     * the model was shown.
     *
     * @var array<string, string>
     */
    private array $idByRef = [];

    /**
     * Map the form's blocks onto the short refs the model is shown.
     *
     * Positional (`b1`, `b2`, …) rather than name-derived: names are Hebrew,
     * frequently duplicated, and change as the conversation goes on, while a
     * position is stable for the length of one turn and trivially unique.
     *
     * @param  array<int, array> $properties
     * @return array<string, array> ref => block, in form order
     */
    public static function mapRefs(array $properties): array
    {
        $byRef = [];
        $position = 0;

        foreach ($properties as $block) {
            if (! is_array($block) || ! is_string($block['id'] ?? null) || $block['id'] === '') {
                continue;
            }

            $position++;
            $byRef[self::REF_PREFIX . $position] = $block;
        }

        return $byRef;
    }

    /**
     * Translate the field ids the editor selected into the refs the model sees.
     *
     * @param  array<string, array> $blocksByRef
     * @param  array<int, string>   $fieldIds
     * @return array<int, string>
     */
    public static function refsForIds(array $blocksByRef, array $fieldIds): array
    {
        $wanted = array_flip(array_values(array_filter($fieldIds, 'is_string')));

        $refs = [];
        foreach ($blocksByRef as $ref => $block) {
            if (isset($wanted[$block['id'] ?? ''])) {
                $refs[] = $ref;
            }
        }

        return $refs;
    }

    /**
     * Whether a turn's changes include anything that actually touched the form.
     *
     * A refusal is recorded as a change so the transcript can say a locked
     * block was skipped, but nothing about the form moved. Counting it would
     * resend an identical block list — closing whatever sidebar the owner had
     * open and registering an undo step for nothing — and would bill a
     * generation for a turn the system declined to carry out.
     *
     * @param  array<int, array>  $changes
     */
    public static function touchedTheForm(array $changes): bool
    {
        foreach ($changes as $change) {
            if (in_array($change['type'] ?? null, [
                self::CHANGE_ADDED, self::CHANGE_UPDATED, self::CHANGE_REMOVED,
                self::CHANGE_MOVED, self::CHANGE_LOGIC, self::CHANGE_RENAMED,
                self::CHANGE_SETTINGS,
            ], true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Turn the answer's form-level operations into proposals for the client.
     *
     * Nothing here is applied. These actions change the form around the block
     * list — the filling experience, above all — and doing that can delete
     * blocks the owner never mentioned, taking every answer already submitted
     * to them. The client owns the transition helper and knows what the form
     * actually holds, so it is the only place that can state the cost and ask.
     *
     * A proposal for the mode the form is already in is dropped rather than
     * passed on, and only actions the schema defines survive.
     *
     * @param  mixed                $operations the answer's `form_operations`
     * @param  array<string, mixed> $params     generation params (presentation_style)
     * @return array<int, array{action: string, style?: string}>
     */
    public static function proposals(mixed $operations, array $params = []): array
    {
        if (! is_array($operations)) {
            return [];
        }

        $currentStyle = $params['presentation_style'] ?? PresentationRules::MODE_CLASSIC;
        $proposals = [];
        $seen = [];

        foreach ($operations as $operation) {
            if (! is_array($operation)) {
                continue;
            }

            $action = $operation['action'] ?? null;

            // An allow-list, not a deny-list. Every action here reaches the
            // owner as a question about their live form, so a new one is added
            // deliberately — never by a model naming something the schema did
            // not define.
            if ($action !== FormChatOperationSchemas::ACTION_SET_PRESENTATION_STYLE) {
                continue;
            }

            // One proposal per action. Two confirmations for the same decision
            // is a dialog the owner cannot answer coherently.
            if (isset($seen[$action])) {
                continue;
            }

            $style = $operation['style'] ?? null;

            $isKnownStyle = in_array($style, [
                PresentationRules::MODE_CLASSIC,
                PresentationRules::MODE_FOCUSED,
            ], true);

            // Dropped rather than passed on: the model is told the current
            // mode, but a turn that misreads it would otherwise put a
            // confirmation on screen for a change that does nothing, which
            // teaches owners to confirm without reading.
            if (! $isKnownStyle || $style === $currentStyle) {
                continue;
            }

            $seen[$action] = true;
            $proposals[] = ['action' => $action, 'style' => $style];
        }

        return $proposals;
    }

    /**
     * A proposed title reduced to the one line a form name actually is, or
     * null when the model proposed no name at all.
     *
     * Separate from `renameTo` so a caller can tell the two rejections apart:
     * "no rename was asked for" is silence, and "a rename was asked for and
     * did not fit" is something the owner has to be told.
     */
    public static function normalizeTitle(mixed $title): ?string
    {
        if (! is_string($title)) {
            return null;
        }

        // Newlines collapse because a form name is one line wherever it is
        // shown, and a model quoting a heading back can carry them in.
        $title = trim(preg_replace('/\s+/u', ' ', $title) ?? '');

        return $title === '' ? null : $title;
    }

    /**
     * The form's new name, or null when this turn does not rename it.
     *
     * Renaming is applied outright rather than proposed: it destroys nothing,
     * it is visible the instant it happens, and it travels in the same undo
     * step as the turn's block edits. A confirmation for it would be one more
     * dialog teaching owners to click through the ones that matter.
     *
     * Dropped when it is blank, when it merely repeats the name the form
     * already has, or when it is longer than the column can hold — a turn that
     * reports a rename the database then rejects is the failure this whole
     * area exists to stop.
     *
     * @param  array<string, mixed>  $params
     */
    public static function renameTo(mixed $title, array $params = []): ?string
    {
        $title = self::normalizeTitle($title);

        if ($title === null || mb_strlen($title) > self::MAX_TITLE_LENGTH) {
            return null;
        }

        $current = $params['form_title'] ?? null;

        return is_string($current) && trim($current) === $title ? null : $title;
    }

    /**
     * What a turn's proposed name means, as one decision.
     *
     * Three outcomes hide behind `renameTo` returning null, and only one of
     * them is silence:
     *
     *  - nothing was proposed, or it repeats the name the form already has —
     *    there is nothing to apply and nothing to say;
     *  - a name was proposed and fits — apply it, and say so;
     *  - a name was proposed and does not fit — apply nothing, and say *that*,
     *    because the summary was written before any of this ran and may
     *    already claim the form was renamed. An owner who reads "done" and
     *    finds the old name still there has been lied to by the interface.
     *
     * Returned together rather than as two calls so the applied title and the
     * line describing it cannot disagree.
     *
     * `applied` also answers whether the turn did any work, which is what the
     * refund keys off: a rename that could not be applied leaves the form
     * exactly as the owner left it, so it is not an edit and is not billed.
     *
     * @param  array<string, mixed>  $params
     * @return array{applied: ?string, change: ?array{type: string, name: string}}
     */
    public static function renameOutcome(mixed $title, array $params = []): array
    {
        $applied = self::renameTo($title, $params);

        if ($applied !== null) {
            return [
                'applied' => $applied,
                'change' => ['type' => self::CHANGE_RENAMED, 'name' => $applied],
            ];
        }

        $proposed = self::normalizeTitle($title);
        $tooLong = $proposed !== null && mb_strlen($proposed) > self::MAX_TITLE_LENGTH;

        return [
            'applied' => null,
            'change' => $tooLong
                ? ['type' => self::CHANGE_RENAME_TOO_LONG, 'name' => $proposed]
                : null,
        ];
    }

    /**
     * @param  array<int, array>    $properties the form as the editor currently holds it
     * @param  array<int, array>    $operations the model's answer
     * @param  array<string, mixed> $params     generation params (presentation_style)
     * @return array{properties: array<int, array>, changes: array<int, array>}
     */
    /**
     * ref => block id as the last `apply()` resolved them.
     *
     * @return array<string, string>
     */
    public function refMap(): array
    {
        return $this->idByRef;
    }

    public function apply(array $properties, array $operations, array $params = []): array
    {
        $this->rejections = [];
        $this->idByRef = [];
        $this->blocksByRef = self::mapRefs($properties);
        $existingIdByRef = array_map(static fn (array $block): string => $block['id'], $this->blocksByRef);

        $sanitizerParams = $params;
        if (is_array($params[GeneratedFormCapabilities::PARAM_KEY] ?? null)) {
            foreach ($this->blocksByRef as $block) {
                $feature = GeneratedFormCapabilities::FIELD_TYPE_FEATURES[$block['type'] ?? ''] ?? null;
                if ($feature !== null) {
                    // Existing groups remain editable after a downgrade. New
                    // blocks are checked against the actual plan below.
                    $sanitizerParams[GeneratedFormCapabilities::PARAM_KEY][$feature] = true;
                }
            }
        }
        $sanitizer = FormBlueprintSanitizer::make($sanitizerParams);
        $sanitizer->seedExistingBlocks($this->blocksByRef);

        $operations = FormChatFieldSettings::foldIntoUpdates($operations, $this->blocksByRef);

        // Pass one: sanitize every block payload the answer carries, in one
        // batch, so a formula in the first added block can point at the second.
        $prepared = $this->prepareBlocks($operations, $existingIdByRef, $sanitizer, $params);

        // The sanitizer registered each added block's ref as it went, so its map
        // now resolves both the blocks that were already here and the ones this
        // turn created — which is what lets "add A, then add B after A" work.
        $idByRef = $sanitizer->refMap() + $existingIdByRef;
        $this->idByRef = $idByRef;

        // Pass two: apply the operations in order. Ordering matters — a `move`
        // may name a block an earlier `add` created.
        $working = array_values(array_filter($properties, 'is_array'));
        $changes = [];
        $outcomes = [];
        $lastImportedId = null;

        foreach ($operations as $index => $operation) {
            if (! is_array($operation)) {
                $outcomes[] = $this->outcome($index, [], 'rejected', 'invalid_operation');
                continue;
            }

            $imported = ($operation[self::IMPORTED] ?? false) === true
                && ($operation['action'] ?? null) === FormChatOperationSchemas::ACTION_ADD;
            if ($imported && $lastImportedId !== null) {
                $operation['after_ref'] = null;
            }

            $reason = $this->rejections[$index] ?? $this->operationRejection($working, $operation, $idByRef);
            if ($reason !== null) {
                $outcomes[] = $this->outcome($index, $operation, 'rejected', $reason);
                continue;
            }

            // Enforced here rather than trusted to the prompt. The listing marks
            // locked blocks and the instructions forbid touching them, but an
            // instruction is a request and this is the owner's explicit
            // "אל תשנה שום שדה אחר בטופס" — the signature block and the terms
            // they had a lawyer read. A rule that holds only when the model
            // cooperates is not a lock.
            if ($this->isLocked($working, $operation, $idByRef)) {
                $changes[] = self::refusal($working, $operation, $idByRef);
                $outcomes[] = $this->outcome($index, $operation, 'rejected', 'locked');

                continue;
            }

            $before = $working;
            $changeCount = count($changes);
            $working = match ($operation['action'] ?? null) {
                FormChatOperationSchemas::ACTION_ADD => $this->applyAdd($working, $operation, $prepared[$index] ?? null, $idByRef, $changes, $imported ? $lastImportedId : null),
                FormChatOperationSchemas::ACTION_UPDATE => $this->applyUpdate($working, $prepared[$index] ?? null, $changes),
                FormChatOperationSchemas::ACTION_DELETE => $this->applyDelete($working, $operation, $idByRef, $changes),
                FormChatOperationSchemas::ACTION_MOVE => $this->applyMove($working, $operation, $idByRef, $changes),
                FormChatOperationSchemas::ACTION_CLEAR_LOGIC => $this->applyClearLogic($working, $operation, $idByRef, $changes),
                default => $working,
            };

            $newChanges = array_slice($changes, $changeCount);
            if (FormChatResult::same($before, $working)) {
                $working = $before;
                $refused = array_filter($newChanges, fn (array $change): bool => $change['type'] === self::CHANGE_REFUSED);
                $changes = array_merge(array_slice($changes, 0, $changeCount), $refused);
                $outcomes[] = $this->outcome(
                    $index,
                    $operation,
                    $refused === [] ? 'no_change' : 'rejected',
                    $refused === [] ? null : 'protected_value',
                );
                continue;
            }

            $keys = $operation['action'] === FormChatOperationSchemas::ACTION_UPDATE
                ? self::blockChangedKeys($before, $working, $idByRef[self::normalizeRef($operation['ref'])] ?? '')
                : [];
            $outcomes[] = $this->outcome($index, $operation, 'applied', null, $keys, $newChanges[0] ?? []);

            if ($imported && is_string($newChanges[0]['id'] ?? null)) {
                $lastImportedId = $newChanges[0]['id'];
            }
        }

        // The plan's question cap guards publishing, so it stops a turn only
        // on a live form, and only a turn that grows it past the cap. A draft
        // saves at any length, and rewording or trimming a form that is
        // already over must never be undone for being over.
        $limit = $params['field_limit'] ?? null;
        $draft = ($params['form_is_draft'] ?? false) === true;
        if (! $draft && is_numeric($limit)
            && self::fieldCount($working) > (int) $limit
            && self::fieldCount($working) > self::fieldCount($properties)) {
            $working = $properties;
            $changes = [];
            foreach ($outcomes as &$outcome) {
                if ($outcome['status'] === 'applied') {
                    $outcome['status'] = 'rejected';
                    $outcome['reason'] = 'field_limit';
                    $outcome['changed_keys'] = [];
                }
            }
            unset($outcome);
        }

        return self::reconcile($properties, [
            'properties' => array_values($working),
            'changes' => $changes,
            'outcomes' => $outcomes,
        ]);
    }

    /**
     * Reconcile once more after all execution stages. A later logic pass can
     * undo an earlier operation; regenerated condition IDs are not a change.
     */
    public static function reconcile(array $before, array $result): array
    {
        $beforeById = array_column($before, null, 'id');
        foreach ($result['properties'] as &$block) {
            $original = $beforeById[$block['id'] ?? ''] ?? null;
            if ($original === null) {
                continue;
            }
            if (FormChatResult::same(self::logicContent($original['logic'] ?? null), self::logicContent($block['logic'] ?? null))) {
                unset($block['logic']);
                if (array_key_exists('logic', $original)) {
                    $block['logic'] = $original['logic'];
                }
            }
            if (FormChatResult::same($original, $block)) {
                $block = $original;
            }
        }
        unset($block);

        $outcomes = self::retainedOutcomes($before, $result['properties'], $result['outcomes']);
        $applied = [];
        $changeTypes = [
            'add' => self::CHANGE_ADDED, 'update' => self::CHANGE_UPDATED,
            'delete' => self::CHANGE_REMOVED, 'move' => self::CHANGE_MOVED,
            'clear_logic' => self::CHANGE_LOGIC, 'logic' => self::CHANGE_LOGIC,
        ];
        foreach ($outcomes as $outcome) {
            if ($outcome['status'] === 'applied') {
                $applied[($changeTypes[$outcome['action']] ?? '') . ':' . $outcome['id']] = true;
            }
        }
        $changes = [];
        foreach ($result['changes'] as $change) {
            $key = $change['type'] . ':' . $change['id'];
            if ($change['type'] === self::CHANGE_REFUSED || isset($applied[$key])) {
                $changes[$key] = $change;
            }
        }

        return [
            'properties' => $result['properties'],
            'changes' => array_values($changes),
            'outcomes' => $outcomes,
        ];
    }

    private static function retainedOutcomes(array $before, array $after, array $outcomes): array
    {
        $beforeById = array_column($before, null, 'id');
        $afterById = array_column($after, null, 'id');
        $beforeOrder = array_column($before, 'id');
        $afterOrder = array_column($after, 'id');
        foreach ($outcomes as &$outcome) {
            if ($outcome['status'] !== 'applied') {
                continue;
            }
            $id = $outcome['id'];
            $retained = match ($outcome['action']) {
                'add' => ! isset($beforeById[$id]) && isset($afterById[$id]),
                'delete' => isset($beforeById[$id]) && ! isset($afterById[$id]),
                'update' => isset($afterById[$id]) && array_intersect(
                    $outcome['changed_keys'],
                    FormChatResult::changedKeys($beforeById[$id] ?? [], $afterById[$id]),
                ) !== [],
                'clear_logic' => isset($afterById[$id]) && ! empty($beforeById[$id]['logic']) && empty($afterById[$id]['logic']),
                'logic' => isset($afterById[$id]) && array_intersect(
                    $outcome['changed_keys'],
                    FormChatResult::changedKeys($beforeById[$id] ?? [], $afterById[$id]),
                ) !== [],
                'move' => isset($beforeById[$id], $afterById[$id])
                    && array_search($id, $beforeOrder, true) !== array_search($id, $afterOrder, true),
                default => false,
            };
            if (! $retained) {
                $outcome['status'] = 'no_change';
                $outcome['changed_keys'] = [];
            }
        }
        unset($outcome);

        return $outcomes;
    }

    /**
     * Sanitize the answer's block payloads together, keyed by the operation
     * they came from.
     *
     * Batched rather than one at a time because the sanitizer builds its ref
     * map as it goes: two blocks added in the same turn can then reference each
     * other, and both can reference anything already in the form.
     *
     * Every payload is given its final id *before* sanitizing — the existing
     * one for an update, a fresh uuid for an add — so results can be matched
     * back by id. The sanitizer legitimately drops payloads (an optionless
     * choice field, a media block with no URL), and matching what survives by
     * position or by name would let one operation's result be handed to
     * another. That is not a cosmetic mix-up: an add matched to an update's
     * result would be spliced in carrying an existing block's uuid, and two
     * blocks sharing an id means two questions sharing one answer.
     *
     * @return array<int, array>
     */
    private function prepareBlocks(array $operations, array $existingIdByRef, FormBlueprintSanitizer $sanitizer, array $params): array
    {
        $editableTypes = array_flip(FormChatEditPrompt::editableFieldTypes($params, $this->blocksByRef));
        $newTypes = array_flip(FormChatEditPrompt::allowedFieldTypes($params));
        $capabilities = GeneratedFormCapabilities::fromParams($params);
        $blockedFlags = $capabilities->blockedFieldFlags();
        $payloads = [];
        $idByIndex = [];
        $updates = [];

        foreach ($operations as $index => $operation) {
            if (is_array($operation) && ($operation['action'] ?? null) === FormChatOperationSchemas::ACTION_UPDATE) {
                $ref = self::normalizeRef($operation['ref'] ?? null) ?? '';
                $updates[$ref][] = $index;
            }
        }

        foreach ($operations as $index => $operation) {
            if (! is_array($operation) || ! is_array($operation['block'] ?? null)) {
                if (is_array($operation) && in_array($operation['action'] ?? null, ['add', 'update'], true)) {
                    $this->rejections[$index] = 'invalid_block';
                }
                continue;
            }

            $action = $operation['action'] ?? null;
            if ($action !== FormChatOperationSchemas::ACTION_ADD && $action !== FormChatOperationSchemas::ACTION_UPDATE) {
                continue;
            }

            $payload = $operation['block'];
            $existing = null;
            if (is_array($payload['core'] ?? null)) {
                $payload = array_merge($payload, $payload['core']);
                unset($payload['core']);
            }
            $type = $payload['type'] ?? null;

            // The chat-only field settings arrive in the model's terms — "only
            // Israeli numbers" as allowed countries — and are stored in the
            // editor's. Translated before anything compares or projects them,
            // so the update's own keys name what is actually stored.
            $declared = $action === FormChatOperationSchemas::ACTION_UPDATE && is_array($operation['changed_keys'] ?? null)
                ? array_values(array_filter($operation['changed_keys'], 'is_string'))
                : null;
            $normalized = FormChatFieldSettings::normalizeRequest($payload, $declared);
            $payload = $normalized['payload'];
            if ($declared !== null && count($declared) === count($operation['changed_keys'])) {
                $operation['changed_keys'] = $normalized['keys'];
                $operations[$index]['changed_keys'] = $normalized['keys'];
            }
            if ($normalized['reason'] !== null) {
                $this->rejections[$index] = $normalized['reason'];
                continue;
            }

            if ($action === FormChatOperationSchemas::ACTION_UPDATE) {
                $ref = self::normalizeRef($operation['ref'] ?? null) ?? '';
                $existing = $this->blocksByRef[$ref] ?? null;

                // Names a block that is not in the form. Dropped rather than
                // guessed at: editing the wrong field is worse than editing none.
                if ($existing === null || ! isset($existingIdByRef[$ref])) {
                    $this->rejections[$index] = 'unknown_ref';
                    continue;
                }
                if (count($updates[$ref]) > 1) {
                    $this->rejections[$index] = 'conflicting_operations';
                    continue;
                }

                // The editor has block types the response schema cannot express
                // — a payment field, most of all. The model is shown those
                // blocks so it knows the form has them, but structured output
                // physically cannot re-emit their type, so every "update" it
                // returns for one is a different type by construction and would
                // be applied as a wholesale replacement. A payment field would
                // come back as a plain number, losing its amount, currency and
                // connected Stripe account.
                if (! isset($editableTypes[$existing['type'] ?? ''])) {
                    $this->rejections[$index] = 'unsupported_type';
                    continue;
                }

                if (array_key_exists('changed_keys', $operation)) {
                    $keys = $operation['changed_keys'];
                    // The chat-only settings arrive here folded in from their
                    // own operation, never from the update schema.
                    $allowed = array_merge(
                        FormChatEditPrompt::settingKeysFor(is_string($type) ? $type : ''),
                        FormFieldSchemas::chatKeysFor(is_string($type) ? $type : ''),
                    );
                    if (! is_array($keys) || ! array_is_list($keys)
                        || count(array_filter($keys, 'is_string')) !== count($keys)
                        || array_diff($keys, $allowed) !== []
                        || array_diff($keys, array_keys($payload)) !== []
                        || ($type !== $existing['type'] && ! in_array('type', $keys, true))) {
                        $this->rejections[$index] = 'invalid_setting';
                        continue;
                    }
                    if (($existing['type'] ?? null) === 'text'
                        && ($existing['generates_auto_increment_id'] ?? false) === true
                        && array_intersect($keys, ['auto_increment_prefix', 'auto_increment_min_digits']) !== []) {
                        $this->rejections[$index] = 'numbering_requires_confirmation';
                        continue;
                    }
                    if ($type === $existing['type']) {
                        if (in_array('repeater', $keys, true)
                            && ! FormChatResult::same($payload['repeater'] ?? null, $existing['repeater'] ?? null)) {
                            $this->rejections[$index] = 'unsupported_nested_edit';
                            continue;
                        }
                    }
                    $base = $type === $existing['type'] ? $existing
                        : array_intersect_key($existing, array_flip($allowed));
                    $payload = array_replace($base, array_intersect_key($payload, array_flip($keys)));
                }
                $payload['id'] = $existingIdByRef[$ref];
            } else {
                $payload['id'] = Str::uuid()->toString();
            }

            if (! is_string($type) || (! isset($newTypes[$type])
                && ! ($action === FormChatOperationSchemas::ACTION_UPDATE && $type === ($existing['type'] ?? null)))) {
                $this->rejections[$index] = 'unsupported_type';
                continue;
            }
            foreach ($blockedFlags as $flag) {
                if (GeneratedFormCapabilities::enablesFieldFlag($flag, $payload[$flag] ?? null)
                    && ! GeneratedFormCapabilities::enablesFieldFlag($flag, $existing[$flag] ?? null)) {
                    $this->rejections[$index] = 'capability_unavailable';
                }
            }
            if (isset($this->rejections[$index])) {
                continue;
            }
            // Untouched rules are restored by applyUpdate, never re-sanitized.
            unset($payload['logic']);
            $idByIndex[$index] = $payload['id'];
            // Compare requested rich text in the same HTML representation the
            // sanitizer returns, not Markdown versus its rendered equivalent.
            $payloads[] = AiRichText::block($payload);
        }

        if ($payloads === []) {
            return [];
        }

        $byId = [];
        foreach ($this->finalisePayloads($sanitizer->sanitizeIncomingBlocks($payloads), $params) as $block) {
            if (is_array($block) && is_string($block['id'] ?? null)) {
                $byId[$block['id']] = $block;
            }
        }

        $prepared = [];
        foreach ($idByIndex as $index => $id) {
            if (isset($byId[$id])) {
                $prepared[$index] = $byId[$id];
                $requested = $payloads[array_search($id, array_column($payloads, 'id'), true)];
                $keys = $operations[$index]['changed_keys'] ?? [];
                $existing = $this->blocksByRef[self::normalizeRef($operations[$index]['ref'] ?? null) ?? ''] ?? null;
                // The capability sanitizer removes paid flags, including false.
                // An explicit disable is allowed and must survive projection.
                foreach ($blockedFlags as $flag) {
                    if (GeneratedFormCapabilities::disablesFieldFlag($flag, $requested[$flag] ?? null)) {
                        $prepared[$index][$flag] = $requested[$flag];
                    }
                }
                if ($existing !== null && array_key_exists('changed_keys', $operations[$index])
                    && ($existing['type'] ?? null) === ($prepared[$index]['type'] ?? null)) {
                    $selected = $existing;
                    foreach ($keys as $key) {
                        if (array_key_exists($key, $prepared[$index])) {
                            $selected[$key] = $prepared[$index][$key];
                        } else {
                            unset($selected[$key]);
                        }
                    }
                    unset($selected['logic']);
                    $prepared[$index] = $selected;
                }
                if (array_diff(
                    FormBlueprintSanitizer::exclusiveFlagConflicts($prepared[$index]),
                    FormBlueprintSanitizer::exclusiveFlagConflicts($existing ?? []),
                ) !== []) {
                    $this->rejections[$index] = 'invalid_setting';
                }
                $fieldReason = FormChatFieldSettings::rejection(
                    $prepared[$index],
                    $existing,
                    $existing === null ? null : $keys,
                );
                if ($fieldReason !== null) {
                    $this->rejections[$index] = $fieldReason;
                }
                // The time zone the field editor stamps when time is first
                // switched on, stamped at the same moment here.
                if ($existing === null || (($existing['with_time'] ?? false) !== true && ($existing['time_only'] ?? false) !== true)) {
                    $prepared[$index] = FormChatFieldSettings::withEditorDefaults($prepared[$index]);
                }
                foreach ($keys as $key) {
                    if (in_array($key, ['formula', 'repeater'], true)) {
                        continue;
                    }
                    if (! self::echoesListing($requested[$key] ?? null)
                        && ! FormChatResult::same($requested[$key] ?? null, $prepared[$index][$key] ?? null)) {
                        $this->rejections[$index] = 'setting_not_applied';
                    }
                }
                // Preserving an undeclared bound must not make the selected
                // option edit impossible to answer.
                if (array_diff(
                    FormChatOutputValidator::selectionErrors($prepared[$index], $params),
                    FormChatOutputValidator::selectionErrors($existing ?? [], $params),
                ) !== []) {
                    $this->rejections[$index] = 'invalid_selection_limits';
                }
                if (($prepared[$index]['type'] ?? null) === 'computed'
                    && empty($prepared[$index]['formula'])
                    && (! empty($requested['formula']) || ($existing['type'] ?? null) !== 'computed')) {
                    $this->rejections[$index] = 'invalid_formula';
                }
            } else {
                $this->rejections[$index] = 'invalid_block';
            }
        }

        return $prepared;
    }

    /**
     * The last two passes every other AI path runs over generated blocks, here
     * applied to the touched ones only.
     *
     * Payment claims are judged against the *whole* form rather than this
     * batch: the sanitizer leaves such copy alone when a real payment field
     * exists, and a batch that happens not to include it would otherwise strip
     * legitimate wording off a form that charges people. Only incoming blocks
     * can be dropped by it — an untouched block is never this turn's business.
     *
     * @param  array<int, array>    $incoming
     * @param  array<string, mixed> $params
     * @return array<int, array>
     */
    private function finalisePayloads(array $incoming, array $params): array
    {
        $existing = array_values($this->blocksByRef);
        $incomingIds = array_flip(array_column($incoming, 'id'));

        $survivors = UnsupportedPaymentClaimSanitizer::sanitizeFields(array_merge($existing, $incoming));
        $survivingIds = array_flip(array_column($survivors, 'id'));

        $kept = array_values(array_filter(
            $incoming,
            static fn (array $block): bool => isset($incomingIds[$block['id'] ?? ''])
                && isset($survivingIds[$block['id'] ?? '']),
        ));

        // Focused mode renders choice and checkbox blocks through their own
        // components. Without this, a field added by conversation to a focused
        // form would render as the classic control beside fields that do not —
        // visibly inconsistent the moment the author looks at the preview.
        return FocusedFormOptimizer::optimizeFormProperties(
            ['properties' => $kept],
            $params['presentation_style'] ?? PresentationRules::MODE_CLASSIC
        )['properties'] ?? $kept;
    }

    private function applyAdd(array $working, array $operation, ?array $block, array $idByRef, array &$changes, ?string $afterId = null): array
    {
        if ($block === null) {
            return $working;
        }

        // Belt and braces on the invariant the whole class exists to keep. Ids
        // are minted per payload before sanitizing, so a collision should be
        // impossible — and if it ever becomes possible again, two blocks
        // sharing an id means two questions sharing one stored answer, which is
        // not a failure worth being quiet about.
        if ($this->indexOf($working, (string) ($block['id'] ?? '')) !== -1) {
            return $working;
        }

        $afterId ??= $this->resolveRef($operation['after_ref'] ?? null, $idByRef);
        $afterIndex = $afterId === null ? -1 : $this->indexOf($working, $afterId);

        // Invalid anchors have already been rejected; null deliberately appends.
        $position = $afterIndex === -1 ? count($working) : $afterIndex + 1;

        // A new block has no earlier version to fall back on, so a marker that
        // reached one has nothing to restore. Dropping the key would add a
        // block with no name — which the save endpoint rejects at a positional
        // index, taking every other edit from the same turn down with it — so
        // the operation is refused instead and said so.
        $block = self::restoreAbridgedValues([], $block, $unresolved);

        if ($unresolved !== []) {
            $changes[] = self::change(self::CHANGE_REFUSED, $block);

            return $working;
        }

        array_splice($working, $position, 0, [$block]);
        $changes[] = self::change(self::CHANGE_ADDED, $block);

        return $working;
    }

    private function applyUpdate(array $working, ?array $block, array &$changes): array
    {
        if ($block === null) {
            return $working;
        }

        $index = $this->indexOf($working, (string) ($block['id'] ?? ''));
        if ($index === -1) {
            return $working;
        }

        $existing = $working[$index];

        // A type change rewrites what the block *is*, so the old type's
        // settings must not linger: a `select` turned into a `date` would keep
        // its options and leave the editor's settings panel showing controls
        // for a field that no longer exists. Conditional logic is the one thing
        // carried across — it names blocks, not settings, so it survives the
        // question changing shape.
        if (($block['type'] ?? null) !== ($existing['type'] ?? null)) {
            foreach (self::PRESERVED_KEYS as $key) {
                if (! array_key_exists($key, $block) && array_key_exists($key, $existing)) {
                    $block[$key] = $existing[$key];
                }
            }

            $block['id'] = $existing['id'];

            // The old block cannot supply the new type's settings, so a marker
            // on one of them has nothing behind it. Leaving the block half-built
            // is worse than not changing its type at all.
            $block = self::restoreAbridgedValues($existing, $block, $unresolved);

            if ($unresolved !== []) {
                $changes[] = self::change(self::CHANGE_REFUSED, $existing);

                return $working;
            }

            $working[$index] = $block;
            $changes[] = self::change(self::CHANGE_UPDATED, $block);

            return $working;
        }

        // The model answers with the block as it should *be*, but only in the
        // keys the schema models. Everything it was never shown — conditional
        // `logic` above all — is carried over from the original; everything it
        // was shown and did not return is cleared, so "drop the placeholder on
        // that field" works as an instruction rather than silently doing
        // nothing.
        $modelled = array_flip(array_merge(
            FormChatEditPrompt::settingKeysFor((string) ($existing['type'] ?? '')),
            // Changed through their own operation, folded into this update.
            FormFieldSchemas::chatKeysFor((string) ($existing['type'] ?? '')),
        ));
        $merged = array_merge(array_diff_key($existing, $modelled), $block);

        foreach (self::PRESERVED_KEYS as $key) {
            if (! array_key_exists($key, $block) && array_key_exists($key, $existing)) {
                $merged[$key] = $existing[$key];
            }
        }

        $merged['id'] = $existing['id'];
        $merged = self::keepUnmodelledOptionSettings($existing, $merged);
        $merged = self::restoreAbridgedValues($existing, $merged);

        $working[$index] = $merged;
        $changes[] = self::change(self::CHANGE_UPDATED, $merged);

        return $working;
    }

    /**
     * Put back any value the model was shown abridged and handed straight back.
     *
     * The listing sends a block's settings in full whenever the form fits, so
     * this rarely fires — but when a form is large enough to be abridged, the
     * difference between a safe edit and a destroyed terms-of-service block is
     * exactly this check. A model that copies the block from the listing, as it
     * is told to, would otherwise save the fragment it was given over the text
     * the owner wrote.
     *
     * Two shapes are refused, and both are things no owner would ever type:
     * a value carrying the abridged marker, and the explicit "leave this alone"
     * marker the prompt offers instead.
     *
     * @param  array<string,mixed>  $existing
     * @param  array<string,mixed>  $merged
     * @param  list<string>|null    $unresolved keys that carried a marker with nothing to restore
     * @return array<string,mixed>
     */
    private static function restoreAbridgedValues(array $existing, array $merged, ?array &$unresolved = null): array
    {
        $unresolved = [];

        foreach ($merged as $key => $value) {
            if (! self::echoesListing($value)) {
                continue;
            }

            if (! array_key_exists($key, $existing)) {
                // Nothing to restore: the marker leaked onto a setting the block
                // did not have. Saving it would show the owner our internal
                // punctuation.
                $unresolved[] = (string) $key;
                unset($merged[$key]);

                continue;
            }

            $merged[$key] = self::restoreValue($existing[$key], $value);
        }

        return $merged;
    }

    /**
     * Put back what the model was not shown without discarding what it changed.
     *
     * Reverting the whole setting is safe for a string, and wrong for a list. A
     * choice list past `MAX_LISTED_OPTIONS` is shown with one synthetic
     * `⟪…⟫+N` label standing in for the rest; a model that renames the options
     * it *was* shown returns those renames alongside that marker. Replacing the
     * key wholesale throws the renames away and reports the update as applied —
     * a silent no-op dressed as success, which is worse than a refusal.
     */
    private static function restoreValue(mixed $existing, mixed $value): mixed
    {
        if (! is_array($value) || ! is_array($existing)) {
            return $existing;
        }

        if (array_is_list($value) !== array_is_list($existing)) {
            return $existing;
        }

        if (array_is_list($value)) {
            return self::restoreList($existing, $value);
        }

        foreach ($value as $key => $nested) {
            if (! self::echoesListing($nested)) {
                continue;
            }

            if (! array_key_exists($key, $existing)) {
                unset($value[$key]);

                continue;
            }

            $value[$key] = self::restoreValue($existing[$key], $nested);
        }

        return $value;
    }

    /**
     * Keep the model's entries, drop the marker, and bring back the ones it
     * never saw.
     *
     * Matching is by `id`, so a list of anything else falls back to the
     * original. An entry the model was shown and dropped comes back too: once a
     * list is abridged there is no way to tell a deletion from an omission, and
     * restoring an option the owner wanted gone is a nuisance where discarding
     * 255 of them is data loss.
     *
     * @param  array<int, mixed>  $existing
     * @param  array<int, mixed>  $value
     * @return array<int, mixed>
     */
    private static function restoreList(array $existing, array $value): array
    {
        $known = [];
        foreach ($existing as $item) {
            if (! is_array($item) || ! isset($item['id']) || ! is_scalar($item['id'])) {
                return $existing;
            }

            $known[(string) $item['id']] = true;
        }

        $kept = [];
        $seen = [];

        foreach ($value as $item) {
            if (self::echoesListing($item)) {
                continue;
            }

            // An entry whose id names nothing in the list is the listing being
            // read back rather than an edit: a model that copies an abridged
            // list returns its *labels*, and inventing ids for them. Merging
            // that produces both copies of everything, so the original stands.
            if (! is_array($item) || ! isset($item['id']) || ! isset($known[(string) $item['id']])) {
                return $existing;
            }

            $kept[] = $item;
            $seen[(string) $item['id']] = true;
        }

        foreach ($existing as $item) {
            if (! isset($seen[(string) $item['id']])) {
                $kept[] = $item;
            }
        }

        return $kept === [] ? $existing : $kept;
    }

    /**
     * Whether a value is the listing echoed back rather than an edit.
     *
     * Arrays are walked because the listing abridges long option lists too, and
     * the marker then sits inside a `select.options` array rather than in a
     * string. A choice block copied back from the listing must be restored
     * wholesale for the same reason a text block is: keeping the model's copy
     * would save the visible options and delete every one past the cap.
     */
    private static function echoesListing(mixed $value): bool
    {
        if (is_array($value)) {
            foreach ($value as $item) {
                if (self::echoesListing($item)) {
                    return true;
                }
            }

            return false;
        }

        if (! is_string($value)) {
            return false;
        }

        return trim($value) === FormChatEditPrompt::UNCHANGED_MARKER
            || str_contains($value, FormChatEditPrompt::ABRIDGED_MARKER);
    }

    /**
     * Attach conditional rules to the form this turn produced.
     *
     * Runs against the *finished* block list, with a sanitizer seeded from it,
     * so a rule can only ever name a block that survived the turn — the logic
     * stage otherwise sees a form that no longer exists and writes conditions
     * pointing at blocks this turn deleted.
     *
     * Only blocks a rule names are touched. The reported changes are diffed
     * rather than assumed, because the sanitizer drops any rule whose operator
     * or action is illegal for its target, and a transcript claiming a rule
     * that was rejected would be worse than one that says nothing.
     *
     * @param  array<int, array> $properties
     * @param  mixed             $rules      the logic stage's answer
     * @return array{properties: array<int, array>, changes: array<int, array>}
     */
    public function applyLogic(array $properties, mixed $rules, array $params = []): array
    {
        $blocksByRef = self::mapRefs($properties);
        $sanitizer = FormBlueprintSanitizer::make($params);
        $sanitizer->seedExistingBlocks($blocksByRef);
        $next = $properties;
        $changes = [];
        $outcomes = [];
        $rules = is_array($rules) ? array_values($rules) : [];
        $ruleCounts = array_count_values(array_filter(array_map(
            static fn (mixed $rule): ?string => is_array($rule) ? self::normalizeRef($rule['ref'] ?? null) : null,
            $rules,
        )));
        if ($rules === []) {
            $outcomes[] = $this->outcome(0, ['action' => 'logic'], 'rejected', 'conditional_logic_not_applied');
        }
        foreach ($rules as $ruleIndex => $rule) {
            $ref = is_array($rule) ? self::normalizeRef($rule['ref'] ?? null) : null;
            $block = $blocksByRef[$ref ?? ''] ?? null;
            $operation = ['action' => 'logic', 'ref' => $ref];
            if ($block === null) {
                $outcomes[] = $this->outcome($ruleIndex, $operation, 'rejected', 'unknown_ref');
                continue;
            }
            if (($ruleCounts[$ref] ?? 0) > 1) {
                $outcomes[] = $this->outcome($ruleIndex, $operation, 'rejected', 'conflicting_operations', [], $block);
                continue;
            }
            $index = $this->indexOf($next, $block['id']);
            $existing = $next[$index];
            $candidate = $existing;
            unset($candidate['logic']);
            $result = $sanitizer->applyLogic(['properties' => [$candidate]], [$rule]);
            $candidate = $result['properties'][0];
            $logic = $candidate['logic'] ?? null;
            if ($logic === null) {
                $outcomes[] = $this->outcome($ruleIndex, $operation, 'rejected', 'invalid_logic', [], $block);
                continue;
            }
            if (self::conditionCount($rule['conditions'] ?? null) !== self::conditionCount($logic['conditions'] ?? null)
                || array_diff($rule['actions'] ?? [], $logic['actions'] ?? []) !== []) {
                $outcomes[] = $this->outcome($ruleIndex, $operation, 'rejected', 'invalid_logic', [], $block);
                continue;
            }
            if (FormChatResult::same(self::logicContent($existing['logic'] ?? null), self::logicContent($logic))) {
                $candidate['logic'] = $existing['logic'];
            }
            if (FormChatResult::same($existing, $candidate)) {
                $outcomes[] = $this->outcome($ruleIndex, $operation, 'no_change', null, [], $block);
                continue;
            }
            if (! empty($existing['ai_locked'])) {
                $changes[] = self::change(self::CHANGE_REFUSED, $existing);
                $outcomes[] = $this->outcome($ruleIndex, $operation, 'rejected', 'locked', [], $block);
                continue;
            }
            $next[$index] = $candidate;
            $changes[] = self::change(self::CHANGE_LOGIC, $next[$index]);
            $outcomes[] = $this->outcome(
                $ruleIndex,
                $operation,
                'applied',
                null,
                FormChatResult::changedKeys($existing, $candidate),
                $block,
            );
        }

        return ['properties' => $next, 'changes' => $changes, 'outcomes' => $outcomes];
    }

    private static function logicContent(mixed $logic): mixed
    {
        if (! is_array($logic)) {
            return $logic;
        }
        unset($logic['identifier']);

        return array_map(self::logicContent(...), $logic);
    }

    private static function conditionCount(mixed $node): int
    {
        if (! is_array($node)) {
            return 0;
        }
        if (array_key_exists('property_meta', $node)) {
            return 1;
        }

        return array_sum(array_map(self::conditionCount(...), $node));
    }

    /**
     * The block summary the logic stage reads, in the ref vocabulary this turn
     * already used.
     *
     * @return array<int, array>
     */
    public static function blocksForLogic(array $properties): array
    {
        $refsById = array_flip(array_map(
            static fn (array $block): string => $block['id'],
            self::mapRefs($properties),
        ));
        $blocks = [];
        foreach (self::mapRefs($properties) as $ref => $block) {
            if (isset($block['logic'])) {
                $block['logic'] = self::logicWithRefs($block['logic'], $refsById);
            }
            $blocks[] = ['ref' => $ref] + $block;
        }

        return $blocks;
    }

    private static function logicWithRefs(mixed $value, array $refsById): mixed
    {
        if (! is_array($value)) {
            return $value;
        }
        if (is_string($value['property_meta']['id'] ?? null)) {
            $id = $value['property_meta']['id'];
            $value['property_meta']['id'] = $refsById[$id] ?? $id;
        }

        return array_map(static fn (mixed $child): mixed => self::logicWithRefs($child, $refsById), $value);
    }

    private function applyDelete(array $working, array $operation, array $idByRef, array &$changes): array
    {
        $id = $this->resolveRef($operation['ref'] ?? null, $idByRef);
        $index = $id === null ? -1 : $this->indexOf($working, $id);

        if ($index === -1) {
            return $working;
        }

        $changes[] = self::change(self::CHANGE_REMOVED, $working[$index]);
        array_splice($working, $index, 1);

        return $working;
    }

    private function applyClearLogic(array $working, array $operation, array $idByRef, array &$changes): array
    {
        $id = $this->resolveRef($operation['ref'] ?? null, $idByRef);
        $index = $id === null ? -1 : $this->indexOf($working, $id);
        if ($index >= 0 && ! empty($working[$index]['logic'])) {
            unset($working[$index]['logic']);
            $changes[] = self::change(self::CHANGE_LOGIC, $working[$index]);
        }

        return $working;
    }

    private function applyMove(array $working, array $operation, array $idByRef, array &$changes): array
    {
        $id = $this->resolveRef($operation['ref'] ?? null, $idByRef);
        $index = $id === null ? -1 : $this->indexOf($working, $id);

        if ($index === -1) {
            return $working;
        }

        $afterRef = $operation['after_ref'] ?? null;
        $afterId = $this->resolveRef($afterRef, $idByRef);
        if ($afterId === $id) {
            return $working;
        }

        // `after_ref: null` means "to the very top". A ref that was given but
        // resolves to nothing means the model named a block that is not there,
        // and moving to an arbitrary position is worse than not moving.
        if ($afterRef !== null && $afterId === null) {
            return $working;
        }

        if ($afterId !== null && $this->indexOf($working, $afterId) === -1) {
            return $working;
        }

        $block = $working[$index];
        $working = \App\Service\Forms\FormFieldOperations::move($working, $id, $afterId, false);
        $target = $this->indexOf($working, $id);

        if ($target !== $index) {
            $changes[] = self::change(self::CHANGE_MOVED, $block);
        }

        return $working;
    }

    private function resolveRef(mixed $ref, array $idByRef): ?string
    {
        $ref = self::normalizeRef($ref);

        return $ref === null ? null : ($idByRef[$ref] ?? null);
    }

    private function indexOf(array $working, string $id): int
    {
        return \App\Service\Forms\FormFieldOperations::indexOf($working, $id);
    }

    /**
     * One entry of the change list the editor renders as "what just happened".
     */
    /**
     * Carry per-option settings the model was never shown back onto the options
     * it returned.
     *
     * The schema models an option as a name and an id, and the sanitizer
     * rebuilds it as exactly that. Everything else an author configured on the
     * option — its score, its image, the conditions deciding when it is offered
     * — is invisible to the model, so a request as small as "rename the second
     * option" came back with all of it silently gone.
     *
     * Matched by id first and by name second, because a rename keeps the id
     * while a re-listing may not.
     *
     * @param  array<string, mixed> $existing
     * @param  array<string, mixed> $merged
     * @return array<string, mixed>
     */
    private static function keepUnmodelledOptionSettings(array $existing, array $merged): array
    {
        $type = $merged['type'] ?? null;

        if (!in_array($type, ['select', 'multi_select'], true)) {
            return $merged;
        }

        $before = $existing[$type]['options'] ?? null;
        $after = $merged[$type]['options'] ?? null;

        if (!is_array($before) || !is_array($after)) {
            return $merged;
        }

        $byId = [];
        $byName = [];

        foreach ($before as $option) {
            if (!is_array($option)) {
                continue;
            }

            $extra = array_diff_key($option, array_flip(['id', 'name']));

            if ($extra === []) {
                continue;
            }

            if (isset($option['id'])) {
                $byId[(string) $option['id']] = $extra;
            }

            if (isset($option['name'])) {
                $byName[(string) $option['name']] = $extra;
            }
        }

        if ($byId === [] && $byName === []) {
            return $merged;
        }

        $merged[$type]['options'] = array_map(function ($option) use ($byId, $byName) {
            if (!is_array($option)) {
                return $option;
            }

            $extra = $byId[(string) ($option['id'] ?? '')]
                ?? $byName[(string) ($option['name'] ?? '')]
                ?? [];

            // The model's own keys win, so an instruction it *was* shown still
            // takes effect.
            return array_merge($extra, $option);
        }, $after);

        return $merged;
    }

    private static function change(string $type, array $block): array
    {
        return [
            'type' => $type,
            'id' => $block['id'] ?? null,
            'name' => is_scalar($block['name'] ?? null) ? (string) $block['name'] : '',
            'field_type' => $block['type'] ?? null,
        ];
    }

    /**
     * Whether an operation targets a block the owner locked against AI edits.
     *
     * `add` is never blocked: a lock protects the block it is set on, it does
     * not freeze the form. The customer whose transcript prompted this asked
     * for exactly that — add a clause above the terms, change nothing else.
     *
     * A `move` is included because reordering a signature block below the
     * declaration it is meant to follow changes what the document means without
     * altering a single character of it. For the same reason a `move` of an
     * *unlocked* block is refused when it would cross a locked one: leaving the
     * signature still and lifting the declaration above it reaches the same
     * result by the same means.
     *
     * @param  array<int, array>  $working
     * @param  array<string, string>  $idByRef
     */
    private function isLocked(array $working, array $operation, array $idByRef): bool
    {
        $action = $operation['action'] ?? null;

        if (! in_array($action, [
            FormChatOperationSchemas::ACTION_UPDATE,
            FormChatOperationSchemas::ACTION_DELETE,
            FormChatOperationSchemas::ACTION_MOVE,
            FormChatOperationSchemas::ACTION_CLEAR_LOGIC,
        ], true)) {
            return false;
        }

        $id = $this->resolveRef($operation['ref'] ?? null, $idByRef);
        $index = $id === null ? -1 : $this->indexOf($working, $id);

        if ($index === -1) {
            return false;
        }

        if (! empty($working[$index]['ai_locked'])) {
            return true;
        }

        return $action === FormChatOperationSchemas::ACTION_MOVE
            && $this->crossesLockedBlock($working, $operation, $idByRef, $index);
    }

    /**
     * Whether a move would carry a block past one the owner locked.
     *
     * @param  array<int, array>  $working
     * @param  array<string, string>  $idByRef
     */
    private function crossesLockedBlock(array $working, array $operation, array $idByRef, int $from): bool
    {
        $afterRef = $operation['after_ref'] ?? null;

        // `after_ref: null` means move to the top, so the block crosses
        // everything above it.
        $to = 0;

        if ($afterRef !== null) {
            $afterId = $this->resolveRef($afterRef, $idByRef);
            $afterIndex = $afterId === null ? -1 : $this->indexOf($working, $afterId);

            if ($afterIndex === -1) {
                return false;
            }

            $to = $afterIndex > $from ? $afterIndex : $afterIndex + 1;
        }

        foreach (range(min($from, $to), max($from, $to)) as $index) {
            if ($index !== $from && ! empty($working[$index]['ai_locked'] ?? null)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<int, array>  $working
     * @param  array<string, string>  $idByRef
     */
    private function refusal(array $working, array $operation, array $idByRef): array
    {
        $id = $this->resolveRef($operation['ref'] ?? null, $idByRef);
        $index = $id === null ? -1 : $this->indexOf($working, $id);

        return self::change(self::CHANGE_REFUSED, $index === -1 ? [] : $working[$index]);
    }

    public static function normalizeRef(mixed $ref): ?string
    {
        if (! is_string($ref)) {
            return null;
        }

        $ref = trim($ref);

        return $ref === '' ? null : Str::snake($ref);
    }

    private function operationRejection(array $working, array $operation, array $idByRef): ?string
    {
        $action = $operation['action'] ?? null;
        if (! in_array($action, ['add', 'update', 'delete', 'move', 'clear_logic'], true)) {
            return 'invalid_operation';
        }
        if ($action !== 'add') {
            $id = $this->resolveRef($operation['ref'] ?? null, $idByRef);
            if ($id === null || $this->indexOf($working, $id) === -1) {
                return 'unknown_ref';
            }
        }
        if (in_array($action, ['add', 'move'], true) && ($operation['after_ref'] ?? null) !== null) {
            $id = $this->resolveRef($operation['after_ref'], $idByRef);
            if ($id === null || $this->indexOf($working, $id) === -1) {
                return 'invalid_anchor';
            }
        }

        return null;
    }

    private function outcome(int $index, array $operation, string $status, ?string $reason = null, array $keys = [], array $change = []): array
    {
        $ref = self::normalizeRef($operation['ref'] ?? null);
        $block = $change !== [] ? $change : ($this->blocksByRef[$ref ?? ''] ?? []);
        $name = $block['name'] ?? $operation['block']['core']['name'] ?? $operation['block']['name'] ?? '';

        return [
            'operation_index' => $index,
            'action' => $operation['action'] ?? null,
            'ref' => $ref,
            'status' => $status,
            'reason' => $reason,
            'id' => $block['id'] ?? null,
            'name' => is_string($name) ? $name : '',
            'changed_keys' => $keys,
        ];
    }

    private static function blockChangedKeys(array $before, array $after, string $id): array
    {
        $old = array_column($before, null, 'id')[$id] ?? [];
        $new = array_column($after, null, 'id')[$id] ?? [];

        return FormChatResult::changedKeys($old, $new);
    }

    /**
     * How many fields the plan counts in a block list: layout blocks are free,
     * and a repeatable group counts itself and every field inside it.
     */
    public static function fieldCount(array $properties): int
    {
        return array_sum(array_map(
            static fn (array $block): int => str_starts_with($block['type'] ?? '', 'nf-')
                ? 0 : RepeaterSchema::planFieldCount($block),
            $properties,
        ));
    }
}
