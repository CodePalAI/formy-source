<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\Forms\FormLogicValueResolver;
use App\Service\Forms\PrefillLinkValue;
use App\Service\Forms\PrefillUrl;
use Carbon\CarbonImmutable;

/**
 * Personal prefilled links, prepared in the chat for one recipient at a time.
 *
 * The workflow is the one support used to walk owners through by hand: open
 * the share tab, fill in only the fields that differ for this client, copy the
 * link, send it. The model's part is reading the request — who the link is for
 * and which values go where. Everything that decides whether the link works is
 * done here, deterministically, against the form as it is *saved*, because a
 * link opens the saved form: a field that exists only in the editor has no
 * identifier the public page answers to, and an option renamed but not saved
 * is not an option a respondent can submit.
 *
 * The model never writes a URL. It names a field by the same short ref it edits
 * with, and this class resolves the ref to the persisted field id, coerces the
 * value into the shape the field reads (`PrefillLinkValue`), and writes the
 * link exactly as the share tab would (`PrefillUrl`).
 *
 * Two things are deliberately kept out of a link turn's reach:
 *
 *  - A recipient's values never become the field's own `prefill`. That is a
 *    default every respondent sees — client A's price on everyone's form. A
 *    turn that carries links has any such write stripped and reported
 *    (`guardDefaults`), and the result is checked again afterwards
 *    (`leakedDefaults`).
 *  - Nothing is sent. The owner copies the link and sends it themselves; no
 *    email, SMS or WhatsApp leaves from here, and no receipt says otherwise.
 */
final class FormChatPrefillLinks
{
    /** Where the prompt reads whether, and from which fields, a link can be built. */
    public const PARAM_CONTEXT = 'prefill_links';

    public const ACTION = 'prefill_link';

    /** The outcome recorded when a recipient's value was kept out of a field's default. */
    public const ACTION_DEFAULT = 'prefill_default';

    /**
     * Past this a link stops surviving the places it is pasted into. Nginx
     * refuses a request line over its 8k header buffer, and a message app
     * truncates long before that.
     */
    public const MAX_URL_LENGTH = 6_000;

    public const FORM_NOT_SAVED = 'link_form_not_saved';

    public const FIELD_NOT_SAVED = 'link_field_not_saved';

    public const UNKNOWN_FIELD = 'link_unknown_field';

    public const NO_VALUES = 'link_no_values';

    public const CONFLICTING_VALUES = 'link_conflicting_values';

    public const TOO_LONG = 'link_too_long';

    public const TOO_MANY = 'link_too_many_recipients';

    public const LOCK_CONFLICTS_LOGIC = 'lock_conflicts_logic';

    public const RECIPIENT_VALUE_NOT_DEFAULT = 'recipient_value_not_default';

    /** Every reason code this capability can report. */
    public const REASON_CODES = [
        self::FORM_NOT_SAVED, self::FIELD_NOT_SAVED, self::UNKNOWN_FIELD, self::NO_VALUES,
        self::CONFLICTING_VALUES, self::TOO_LONG, self::TOO_MANY,
        PrefillLinkValue::UNSUPPORTED, PrefillLinkValue::INVALID_VALUE, PrefillLinkValue::INVALID_OPTION,
        PrefillLinkValue::AMBIGUOUS_OPTION, PrefillLinkValue::CARD_NUMBER,
        self::LOCK_CONFLICTS_LOGIC, self::RECIPIENT_VALUE_NOT_DEFAULT,
    ];

    /** Conditional actions a locked field can still carry without failing the form's validator. */
    private const LOCK_COMPATIBLE_ACTIONS = ['enable-block', 'require-answer', 'make-it-optional', FormLogicValueResolver::ACTION];

    /**
     * Settings that decide how a link's value is read. A field whose editor
     * copy differs from its saved copy in any of these has unsaved changes the
     * link would be built against wrongly.
     */
    private const FLAG_KEYS = [
        'allow_creation', 'allow_other', 'with_time', 'time_only', 'date_range', 'disable_past_dates',
        'disable_future_dates', 'multi_lines', 'use_simple_text_input', 'generates_uuid',
        'generates_auto_increment_id', 'file_upload', 'secret_input',
    ];

    private const NUMBER_KEYS = [
        'max_selection', 'min_value', 'max_value', 'rating_max_value', 'scale_min_value', 'scale_max_value',
        'scale_step_value', 'slider_min_value', 'slider_max_value', 'slider_step_value', 'max_char_limit',
    ];

    private const TEXT_KEYS = ['type', 'input_mask', 'pdf_display_mode'];

    /**
     * What the job knows about the saved form, in the shape the executor and
     * the eval harness share. Null for a form that has never been saved.
     *
     * @return array{share_url: string, visibility: string, closed: bool, password: bool, signing_flow: bool, properties: list<array<string, mixed>>}
     */
    public static function publishedForm(Form $form): array
    {
        return [
            'share_url' => (string) $form->share_url,
            'visibility' => (string) $form->visibility,
            'closed' => (bool) ($form->is_closed || $form->max_number_of_submissions_reached),
            'password' => (bool) $form->has_password,
            'signing_flow' => (bool) $form->signing_flow_enabled && $form->signingSteps()->exists(),
            'properties' => array_values(array_filter((array) $form->properties, 'is_array')),
        ];
    }

    /**
     * The prompt's view of it: whether there is a saved form at all, and which
     * of the editor's fields a link cannot carry yet.
     *
     * @param  list<array<string, mixed>>  $editorProperties
     * @return array{saved: bool, unsaved_field_ids: list<string>}
     */
    public static function promptContext(array $editorProperties, ?array $published): array
    {
        if ($published === null) {
            return ['saved' => false, 'unsaved_field_ids' => []];
        }

        $saved = self::fieldsById($published['properties'] ?? []);
        $unsaved = [];
        foreach ($editorProperties as $block) {
            $id = is_array($block) && is_scalar($block['id'] ?? null) ? (string) $block['id'] : '';
            $type = is_string($block['type'] ?? null) ? $block['type'] : '';
            if ($id === '' || str_starts_with($type, 'nf-')) {
                continue;
            }
            if (! isset($saved[$id]) || self::linkShape($block) !== self::linkShape($saved[$id])) {
                $unsaved[] = $id;
            }
        }

        return ['saved' => true, 'unsaved_field_ids' => $unsaved];
    }

    /**
     * The links the answer asked for, cleaned into one shape.
     *
     * @return list<array{recipient: string, fields: list<array{ref: string, values: list<string>, lock: bool}>}>
     */
    public static function requested(mixed $raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $links = [];
        foreach (array_values($raw) as $link) {
            if (! is_array($link)) {
                continue;
            }

            $fields = [];
            foreach (is_array($link['fields'] ?? null) ? $link['fields'] : [] as $entry) {
                if (! is_array($entry) || ! is_scalar($entry['ref'] ?? null)) {
                    continue;
                }

                $values = $entry['values'] ?? [];
                $values = is_array($values) ? $values : [$values];
                $fields[] = [
                    'ref' => self::normalizeRef((string) $entry['ref']),
                    'values' => array_values(array_map(
                        static fn (mixed $value): string => is_scalar($value) ? (string) $value : '',
                        array_filter($values, 'is_scalar'),
                    )),
                    'lock' => ($entry['lock'] ?? false) === true,
                ];
            }

            $links[] = [
                'recipient' => self::recipientLabel($link['recipient'] ?? null),
                'fields' => $fields,
            ];
        }

        return $links;
    }

    /**
     * Build every requested link that can be built, and say why for the rest.
     *
     * @param  list<array{recipient: string, fields: list<array{ref: string, values: list<string>, lock: bool}>}>  $requested
     * @param  array<string, array<string, mixed>>  $blocksByRef  the editor's blocks, by the refs the model was shown
     * @param  array<int, mixed>  $operations  this turn's operations, to recognise a field it adds
     * @return array{links: list<array>, outcomes: list<array>, lock_refs: array<string, true>, link_refs: array<string, true>, recipient_values: array<string, true>, sensitive: array<string, string>, hidden: array<string, string>}
     */
    public static function build(array $requested, array $blocksByRef, array $operations, ?array $published, ?CarbonImmutable $today = null): array
    {
        $result = [
            'links' => [], 'outcomes' => [], 'lock_refs' => [], 'link_refs' => [],
            'recipient_values' => self::recipientValues($requested),
            'sensitive' => [], 'hidden' => [],
        ];

        foreach ($requested as $link) {
            foreach ($link['fields'] as $entry) {
                $result['link_refs'][$entry['ref']] = true;
            }
        }

        if ($requested === []) {
            return $result;
        }

        if ($published === null) {
            foreach ($requested as $index => $link) {
                $result['outcomes'][] = self::outcome($index, $link['recipient'], 'rejected', self::FORM_NOT_SAVED);
            }

            return $result;
        }

        $saved = self::fieldsById($published['properties'] ?? []);
        $added = self::addedBlocksByRef($operations);

        foreach ($requested as $index => $link) {
            if ($index >= FormChatOperationSchemas::MAX_PREFILL_LINKS) {
                $result['outcomes'][] = self::outcome($index, $link['recipient'], 'rejected', self::TOO_MANY);

                continue;
            }

            if ($link['fields'] === []) {
                $result['outcomes'][] = self::outcome($index, $link['recipient'], 'rejected', self::NO_VALUES);

                continue;
            }

            $resolved = [];
            $failure = null;
            foreach ($link['fields'] as $entry) {
                $block = $blocksByRef[$entry['ref']] ?? null;

                if ($block === null) {
                    $failure = isset($added[$entry['ref']])
                        ? ['reason' => self::FIELD_NOT_SAVED, 'ref' => $entry['ref'], 'field' => $added[$entry['ref']]]
                        : ['reason' => self::UNKNOWN_FIELD, 'ref' => $entry['ref']];

                    break;
                }

                $id = (string) $block['id'];
                $name = self::fieldName($block);
                $field = $saved[$id] ?? null;

                if ($field === null || self::linkShape($block) !== self::linkShape($field)) {
                    $failure = ['reason' => self::FIELD_NOT_SAVED, 'ref' => $entry['ref'], 'id' => $id, 'field' => $name];

                    break;
                }

                $value = PrefillLinkValue::resolve($field, $entry['values'], $today);

                if (! $value['ok']) {
                    $failure = [
                        'reason' => $value['reason'], 'ref' => $entry['ref'], 'id' => $id, 'field' => $name,
                        'value' => $value['value'], 'options' => $value['options'],
                    ];

                    break;
                }

                // The same field twice in one link is either a repeat — kept
                // once — or two different answers to one question, which is
                // not something to settle by picking one.
                if (isset($resolved[$id])) {
                    if ($resolved[$id]['params'] === $value['params']) {
                        $resolved[$id]['lock'] = $resolved[$id]['lock'] || $entry['lock'];

                        continue;
                    }

                    $failure = ['reason' => self::CONFLICTING_VALUES, 'ref' => $entry['ref'], 'id' => $id, 'field' => $name];

                    break;
                }

                $resolved[$id] = [
                    'ref' => $entry['ref'], 'name' => $name, 'type' => (string) $field['type'],
                    'params' => $value['params'], 'display' => $value['display'],
                    'sensitive' => $value['sensitive'], 'hidden' => ! empty($field['hidden']), 'lock' => $entry['lock'],
                ];
                // What the value became — "2" read as "חבילה 2" — is as much
                // this client's as what the model wrote, so a default set to
                // either is caught.
                foreach ($value['params'] as [, $written]) {
                    $comparable = self::comparable($written);
                    if ($comparable !== '' && ! in_array($comparable, ['true', 'false', '0', '1'], true)) {
                        $result['recipient_values'][$comparable] = true;
                    }
                }
            }

            if ($failure !== null) {
                $result['outcomes'][] = array_replace(
                    self::outcome($index, $link['recipient'], 'rejected', $failure['reason']),
                    [
                        'ref' => $failure['ref'] ?? null,
                        'id' => $failure['id'] ?? null,
                        'field' => $failure['field'] ?? null,
                        'value' => $failure['value'] ?? null,
                        'options' => array_slice($failure['options'] ?? [], 0, 30),
                    ],
                );

                continue;
            }

            // Form order, the order the share tab writes them in.
            $pairs = [];
            $fields = [];
            foreach ($published['properties'] ?? [] as $property) {
                $id = is_array($property) && is_scalar($property['id'] ?? null) ? (string) $property['id'] : '';
                if ($id === '' || ! isset($resolved[$id])) {
                    continue;
                }

                $entry = $resolved[$id];
                array_push($pairs, ...$entry['params']);
                $fields[] = [
                    'id' => $id, 'ref' => $entry['ref'], 'name' => $entry['name'], 'type' => $entry['type'],
                    'value' => $entry['display'], 'lock' => $entry['lock'], 'locked' => false,
                ];
            }

            $url = PrefillUrl::build((string) $published['share_url'], $pairs);

            if (strlen($url) > self::MAX_URL_LENGTH) {
                $result['outcomes'][] = self::outcome($index, $link['recipient'], 'rejected', self::TOO_LONG);

                continue;
            }

            foreach ($resolved as $id => $entry) {
                if ($entry['lock']) {
                    $result['lock_refs'][$entry['ref']] = true;
                }
                if ($entry['sensitive']) {
                    $result['sensitive'][$id] = $entry['name'];
                }
                if ($entry['hidden']) {
                    $result['hidden'][$id] = $entry['name'];
                }
            }

            $result['links'][] = ['recipient' => $link['recipient'], 'url' => $url, 'fields' => $fields];
            $result['outcomes'][] = self::outcome($index, $link['recipient'], 'applied', null);
        }

        return $result;
    }

    /**
     * Keep a recipient's values out of the form's own defaults.
     *
     * A field's `prefill` is what every respondent finds in it. In a turn
     * that prepares a link for one client, writing that client's price there
     * is the leak this feature must never cause — every other client would
     * open the form on the first one's price. So in such a turn a default may
     * not be set on any field a link fills, nor to any value a link carries;
     * the rest of the operation still happens, and the refusal is reported.
     *
     * @param  array<int, mixed>  $operations
     * @param  array{link_refs: array<string, true>, recipient_values: array<string, true>}  $links
     * @param  array<string, array<string, mixed>>  $blocksByRef
     * @return array{0: array<int, mixed>, 1: list<array>}
     */
    public static function guardDefaults(array $operations, array $links, array $blocksByRef): array
    {
        if ($links['link_refs'] === [] && $links['recipient_values'] === []) {
            return [$operations, []];
        }

        $outcomes = [];
        foreach ($operations as $index => $operation) {
            if (! is_array($operation) || ! is_array($operation['block'] ?? null)) {
                continue;
            }

            $action = $operation['action'] ?? null;
            $block = $operation['block'];
            $nested = is_array($block['core'] ?? null) && array_key_exists('prefill', $block['core']);
            $prefill = $nested ? $block['core']['prefill'] : ($block['prefill'] ?? null);

            if ($action === FormChatOperationSchemas::ACTION_UPDATE) {
                $ref = self::normalizeRef((string) ($operation['ref'] ?? ''));
                $keys = $operation['changed_keys'] ?? null;
                $declared = is_array($keys) ? in_array('prefill', $keys, true) : ($nested || array_key_exists('prefill', $block));

                // Clearing a default is always allowed: it is how the owner
                // takes one client's value back out of everyone's form.
                if (! $declared || self::isEmptyDefault($prefill)
                    || (! isset($links['link_refs'][$ref]) && ! self::isRecipientValue($prefill, $links['recipient_values']))) {
                    continue;
                }

                if (is_array($keys)) {
                    $operation['changed_keys'] = array_values(array_diff($keys, ['prefill']));
                }
                // The payload keeps what the field already holds, so nothing
                // that merges the payload wholesale can carry the value either.
                $existing = $blocksByRef[$ref]['prefill'] ?? null;
                if ($nested) {
                    $operation['block']['core']['prefill'] = $existing;
                } else {
                    $operation['block']['prefill'] = $existing;
                }

                $operations[$index] = $operation;
                $outcomes[] = array_replace(
                    self::outcome($index, self::fieldName($blocksByRef[$ref] ?? $block), 'rejected', self::RECIPIENT_VALUE_NOT_DEFAULT),
                    ['action' => self::ACTION_DEFAULT, 'ref' => $ref, 'id' => $blocksByRef[$ref]['id'] ?? null],
                );

                continue;
            }

            if ($action === FormChatOperationSchemas::ACTION_ADD && self::isRecipientValue($prefill, $links['recipient_values'])) {
                if ($nested) {
                    $operation['block']['core']['prefill'] = null;
                } else {
                    $operation['block']['prefill'] = null;
                }

                $operations[$index] = $operation;
                $outcomes[] = array_replace(
                    self::outcome($index, self::fieldName($block['core'] ?? $block), 'rejected', self::RECIPIENT_VALUE_NOT_DEFAULT),
                    ['action' => self::ACTION_DEFAULT],
                );
            }
        }

        return [$operations, $outcomes];
    }

    /**
     * Lock exactly the fields the owner asked to lock, as ordinary updates.
     *
     * They go through the editor like any other update, so a block the owner
     * locked against AI changes is refused there with the usual reason — the
     * link is still built, only the lock is not. A field carrying a rule that
     * a locked field cannot hold is left unlocked and reported, rather than
     * locked into a form the validator would then refuse whole.
     *
     * An update the model already wrote for the same block absorbs the lock:
     * two updates to one block are refused as conflicting, which would lose
     * both.
     *
     * @param  array<int, mixed>  $operations
     * @param  array<string, true>  $lockRefs
     * @param  array<string, array<string, mixed>>  $blocksByRef
     * @return array{0: array<int, mixed>, 1: array<string, int>, 2: list<array>}
     */
    public static function withLocks(array $operations, array $lockRefs, array $blocksByRef): array
    {
        $indexes = [];
        $outcomes = [];

        foreach (array_keys($lockRefs) as $ref) {
            $block = $blocksByRef[$ref] ?? null;
            if ($block === null) {
                continue;
            }

            if (! self::canBeLocked($block)) {
                $outcomes[] = array_replace(
                    self::outcome(count($operations), self::fieldName($block), 'rejected', self::LOCK_CONFLICTS_LOGIC),
                    ['action' => FormChatOperationSchemas::ACTION_UPDATE, 'ref' => $ref, 'id' => $block['id'] ?? null],
                );

                continue;
            }

            $merged = false;
            foreach ($operations as $index => $operation) {
                if (! is_array($operation) || ($operation['action'] ?? null) !== FormChatOperationSchemas::ACTION_UPDATE
                    || self::normalizeRef((string) ($operation['ref'] ?? '')) !== $ref || ! is_array($operation['block'] ?? null)) {
                    continue;
                }

                $keys = is_array($operation['changed_keys'] ?? null) ? $operation['changed_keys'] : [];
                $operation['changed_keys'] = array_values(array_unique([...$keys, 'disabled']));
                if (is_array($operation['block']['core'] ?? null)) {
                    $operation['block']['core']['disabled'] = true;
                } else {
                    $operation['block']['disabled'] = true;
                }

                $operations[$index] = $operation;
                $indexes[$ref] = $index;
                $merged = true;

                break;
            }

            if (! $merged) {
                $operations[] = [
                    'action' => FormChatOperationSchemas::ACTION_UPDATE,
                    'ref' => $ref,
                    'changed_keys' => ['disabled'],
                    'block' => ['type' => $block['type'] ?? null, 'disabled' => true],
                ];
                $indexes[$ref] = array_key_last($operations);
            }
        }

        return [$operations, $indexes, $outcomes];
    }

    /**
     * Whether any field now carries one of this turn's recipient values as its
     * default when it did not before. Run over the finished block list, after
     * every stage that could have written one.
     *
     * @param  list<array<string, mixed>>  $before
     * @param  list<array<string, mixed>>  $after
     * @param  array<string, true>  $recipientValues
     */
    public static function leakedDefaults(array $before, array $after, array $recipientValues): bool
    {
        if ($recipientValues === []) {
            return false;
        }

        $previous = self::fieldsById($before);
        foreach ($after as $block) {
            $id = is_array($block) && is_scalar($block['id'] ?? null) ? (string) $block['id'] : '';
            $prefill = $block['prefill'] ?? null;

            if ($id === '' || ! self::isRecipientValue($prefill, $recipientValues)) {
                continue;
            }

            if (! FormChatResult::same($prefill, $previous[$id]['prefill'] ?? null)) {
                return true;
            }
        }

        return false;
    }

    /**
     * The links as the client shows them, and the caveats that go with them.
     *
     * Read after the turn has run, so a lock is reported as it ended up — on,
     * already on, or refused — rather than as it was asked for.
     *
     * @param  array{links: list<array>, sensitive: array<string, string>, hidden: array<string, string>}  $built
     * @param  list<array<string, mixed>>  $properties  the turn's finished block list
     * @param  array<string, string>  $lockStatus  ref => the lock update's outcome status
     * @return array{links: list<array>, notices: list<array{code: string, fields?: list<string>}>}
     */
    public static function finish(array $built, array $properties, array $lockStatus, ?array $published): array
    {
        if ($built['links'] === []) {
            return ['links' => [], 'notices' => []];
        }

        $final = self::fieldsById($properties);
        $locked = [];
        $lockedRequired = false;
        $links = [];

        foreach ($built['links'] as $link) {
            $fields = [];
            foreach ($link['fields'] as $field) {
                $now = $final[$field['id']] ?? null;
                $isLocked = $field['lock'] && $now !== null && ! empty($now['disabled']);
                if ($isLocked) {
                    $locked[$field['id']] = $field['name'];
                    $lockedRequired = $lockedRequired || (! empty($now['required']) && empty($now['hidden']));
                }

                $fields[] = [
                    'id' => $field['id'], 'name' => $field['name'], 'type' => $field['type'],
                    'value' => $field['value'], 'locked' => $isLocked,
                ];
            }

            $links[] = ['recipient' => $link['recipient'], 'url' => $link['url'], 'fields' => $fields];
        }

        $notices = [['code' => 'values_visible']];

        if (($published['visibility'] ?? 'public') === 'draft') {
            $notices[] = ['code' => 'form_not_published'];
        } elseif (! empty($published['closed']) || ($published['visibility'] ?? null) === 'closed') {
            $notices[] = ['code' => 'form_closed'];
        }

        if (! empty($published['password'])) {
            $notices[] = ['code' => 'form_password'];
        }

        if ($built['hidden'] !== []) {
            $notices[] = ['code' => 'hidden_fields', 'fields' => array_values(array_unique($built['hidden']))];
        }

        if ($built['sensitive'] !== []) {
            $notices[] = ['code' => 'sensitive_values', 'fields' => array_values(array_unique($built['sensitive']))];
        }

        if ($locked !== []) {
            // One line for what the lock does to everyone who opens the form,
            // worded for whether this turn added it — it then holds from the
            // next save — and for whether a field it covers is required, which
            // is when someone without a personal link cannot send at all.
            $notices[] = [
                'code' => (in_array('applied', $lockStatus, true) ? 'lock_after_save' : 'lock_for_everyone')
                    . ($lockedRequired ? '_required' : ''),
                'fields' => array_values(array_unique($locked)),
            ];
            // Honest about what a lock is: it stops the value being changed in
            // the form, not in the address it arrives in. The route that keeps
            // values out of any address exists, so it is named — with the one
            // thing it needs when this form does not have it yet.
            $notices[] = ['code' => ! empty($published['signing_flow']) ? 'lock_not_tamper_proof' : 'lock_not_tamper_proof_no_flow'];
        }

        return ['links' => $links, 'notices' => $notices];
    }

    /**
     * Whether a lock can be added without making the form fail validation.
     *
     * The save validator refuses a disabled field carrying a rule it could no
     * longer act on — hiding it, showing it, disabling it again. Adding the
     * lock anyway would have the whole turn rolled back as an invalid form.
     */
    private static function canBeLocked(array $block): bool
    {
        $actions = $block['logic']['actions'] ?? null;
        if (! is_array($actions) || $actions === []) {
            return true;
        }

        return array_diff($actions, self::LOCK_COMPATIBLE_ACTIONS) === [];
    }

    /**
     * Every value a link in this turn carries, and every recipient it is for,
     * in a form two writings of the same value compare equal in.
     *
     * Checkbox states and bare zeros and ones are left out: "true" as a link's
     * answer says nothing about whether a default of "true" elsewhere in the
     * same turn is that client's.
     *
     * @param  list<array{recipient: string, fields: list<array{values: list<string>}>}>  $requested
     * @return array<string, true>
     */
    private static function recipientValues(array $requested): array
    {
        $values = [];
        foreach ($requested as $link) {
            $candidates = [$link['recipient']];
            foreach ($link['fields'] as $entry) {
                array_push($candidates, ...$entry['values']);
            }

            foreach ($candidates as $candidate) {
                $normalized = self::comparable($candidate);
                if ($normalized !== '' && ! in_array($normalized, ['true', 'false', '0', '1'], true)) {
                    $values[$normalized] = true;
                }
            }
        }

        return $values;
    }

    private static function isEmptyDefault(mixed $prefill): bool
    {
        return $prefill === null || $prefill === '' || $prefill === [] || $prefill === false;
    }

    /**
     * @param  array<string, true>  $values
     */
    private static function isRecipientValue(mixed $prefill, array $values): bool
    {
        if ($values === []) {
            return false;
        }

        foreach (is_array($prefill) ? $prefill : [$prefill] as $item) {
            if (is_scalar($item) && isset($values[self::comparable((string) $item)])) {
                return true;
            }
        }

        return false;
    }

    private static function comparable(string $value): string
    {
        $value = mb_strtolower(trim($value));
        $value = preg_replace('/(₪|ש["״׳\']?ח|nis|ils)/iu', '', $value) ?? $value;

        return preg_replace('/[\s,\x{00A0}\x{200E}\x{200F}]+/u', '', $value) ?? '';
    }

    /**
     * The blocks this turn adds, by the ref the model gave each one, so a link
     * naming one is told the field is not saved yet rather than that it does
     * not exist.
     *
     * @param  array<int, mixed>  $operations
     * @return array<string, string>  ref => the new block's name
     */
    private static function addedBlocksByRef(array $operations): array
    {
        $added = [];
        foreach ($operations as $operation) {
            if (! is_array($operation) || ($operation['action'] ?? null) !== FormChatOperationSchemas::ACTION_ADD
                || ! is_array($operation['block'] ?? null)) {
                continue;
            }

            $block = $operation['block'];
            $core = is_array($block['core'] ?? null) ? $block['core'] : $block;
            $ref = is_scalar($core['ref'] ?? null) ? self::normalizeRef((string) $core['ref']) : '';
            if ($ref !== '') {
                $added[$ref] = self::fieldName($core);
            }
        }

        return $added;
    }

    /**
     * The settings that decide how a value in a link is read, normalised so a
     * missing key, null and false compare equal.
     *
     * @param  array<string, mixed>  $field
     * @return array<string, mixed>
     */
    private static function linkShape(array $field): array
    {
        $shape = [];
        foreach (self::TEXT_KEYS as $key) {
            $shape[$key] = is_scalar($field[$key] ?? null) && trim((string) $field[$key]) !== '' ? trim((string) $field[$key]) : null;
        }
        foreach (self::FLAG_KEYS as $key) {
            $shape[$key] = ! empty($field[$key]);
        }
        foreach (self::NUMBER_KEYS as $key) {
            $shape[$key] = is_numeric($field[$key] ?? null) ? (float) $field[$key] : null;
        }

        $type = $shape['type'];
        if ($type === 'select' || $type === 'multi_select') {
            $shape['options'] = array_values(array_map(
                static fn (mixed $option): string => is_array($option) && is_scalar($option['name'] ?? null) ? (string) $option['name'] : '',
                is_array($field[$type]['options'] ?? null) ? $field[$type]['options'] : [],
            ));
        }

        return $shape;
    }

    /**
     * @param  array<int, mixed>  $properties
     * @return array<string, array<string, mixed>>
     */
    private static function fieldsById(array $properties): array
    {
        $byId = [];
        foreach ($properties as $property) {
            if (is_array($property) && is_scalar($property['id'] ?? null) && (string) $property['id'] !== '') {
                $byId[(string) $property['id']] = $property;
            }
        }

        return $byId;
    }

    private static function fieldName(array $block): string
    {
        $name = is_scalar($block['name'] ?? null) ? trim(preg_replace('/\s+/u', ' ', (string) $block['name']) ?? '') : '';

        return mb_substr($name, 0, 120);
    }

    private static function recipientLabel(mixed $value): string
    {
        $label = is_scalar($value) ? (string) $value : '';
        $label = preg_replace('/[\p{Cc}\p{Cf}]+/u', '', $label) ?? '';
        $label = trim(preg_replace('/\s+/u', ' ', $label) ?? '');

        return mb_substr($label, 0, 80);
    }

    private static function normalizeRef(string $ref): string
    {
        return ltrim(trim($ref), '@');
    }

    private static function outcome(int $index, string $name, string $status, ?string $reason): array
    {
        return [
            'operation_index' => $index, 'action' => self::ACTION, 'ref' => null, 'status' => $status,
            'reason' => $reason, 'id' => null, 'name' => $name, 'changed_keys' => [],
        ];
    }
}
