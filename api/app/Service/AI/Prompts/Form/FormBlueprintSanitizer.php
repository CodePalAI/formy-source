<?php

namespace App\Service\AI\Prompts\Form;

use App\Models\Forms\Form;
use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\AI\AiRichText;
use App\Service\AI\FormChat\FormChatOwnerWords;
use App\Service\Forms\FormLogicValueResolver;
use App\Service\Forms\FormRegex;
use App\Service\Forms\AutoNumber\AutoNumberFormat;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterConditions;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;

/**
 * Formy: turns a raw AI blueprint into a structure the form editor and the
 * `UserFormRequest` validator both accept.
 *
 * The generator runs against OpenAI structured outputs in strict mode, which
 * forces every schema key to be present and non-optional. That means a model
 * with nothing useful to say still has to emit *something* - typically `null`,
 * an out-of-range number, or a plausible-looking key that does not apply to the
 * block type it landed on. Left alone those values overwrite the form defaults
 * and produce a form that either looks broken or fails to save.
 *
 * So this class is deliberately total: it drops anything it cannot prove valid
 * rather than trusting the model, and it never throws. A generated form that is
 * missing one speculative setting is a far better outcome than one the user
 * cannot save.
 */
class FormBlueprintSanitizer
{
    /**
     * Cap uploads at the free-tier ceiling. Bigger values are silently clamped
     * because the model likes to invent generous limits the plan does not allow.
     */
    private const MAX_FILE_SIZE_MB = 25;

    /** Layout blocks accept no validation or input-specific settings. */
    /** Mirrors `TypePropertyValidator`'s cap on `computed.formula`. */
    private const MAX_FORMULA_LENGTH = 1024;

    private const LAYOUT_PREFIX = 'nf-';

    /**
     * The editor's ceilings (`FieldRangeSettings.vue`, `FieldOptions.vue`).
     */
    private const MAX_SCALE_STEPS = 20;

    private const MAX_RATING_STARS = 10;

    /**
     * Settings whose value must belong to an enum owned by the Form model.
     */
    private const ENUM_SETTINGS = [
        'theme' => Form::THEMES,
        'width' => Form::WIDTHS,
        'size' => Form::SIZES,
        'text_size' => Form::TEXT_SIZES,
        'font_family' => Form::FONT_FAMILIES,
        'border_radius' => Form::BORDER_RADIUS,
        'dark_mode' => Form::DARK_MODE_VALUES,
        'success_template' => Form::SUCCESS_TEMPLATES,
    ];

    /**
     * Mutually exclusive flags, in priority order: when several are enabled the
     * first one wins and the rest are dropped. The form editor guards these in
     * the UI, so a blueprint that sets both leaves the field in a state the user
     * could never have produced by hand.
     */
    /**
     * Pairs the field editor also keeps apart, resolved on generated blocks
     * the same way but not reported as conflicts on stored ones, which may
     * predate the editor's guard.
     */
    private const RESOLVED_FLAGS = [
        // `stampToday` fills a single day, and a range answered with a start
        // alone demands an end date even on an optional field.
        'date' => [
            ['date_range', 'prefill_today'],
        ],
    ];

    private const EXCLUSIVE_FLAGS = [
        'date' => [
            // A range keeps its times (the range picker has them); hours-only
            // drops the calendar, and with it both.
            ['time_only', 'date_range'],
            ['time_only', 'with_time'],
            ['disable_past_dates', 'disable_future_dates'],
        ],
        'text' => [
            ['secret_input', 'multi_lines'],
            ['generates_uuid', 'generates_auto_increment_id'],
            // A mask types into one masked box: never a hidden-input or a
            // multi-line field (`InputMaskOptions.vue`). Strings are never
            // resolved by `applyExclusiveFlags`, so a turn that adds a mask
            // to such a field is refused rather than quietly rewritten.
            ['input_mask', 'secret_input'],
            ['input_mask', 'multi_lines'],
        ],
    ];

    private array $refToId = [];

    private array $blocksById = [];

    private array $seededBlocksById = [];

    private array $repeaterRefsById = [];

    private static ?array $conditionMapping = null;

    /**
     * Block positions while generated logic is applied, keyed by id; -1 for a
     * hidden field, which may be tested from anywhere. Empty otherwise.
     *
     * @var array<string, int>
     */
    private array $logicPositions = [];

    /**
     * The operator table, resolved through the app config when one is booted and
     * read straight from the file config points at otherwise. The sanitizer runs
     * inside a queued job and in plain unit tests, so it cannot assume a
     * container is available.
     */
    public static function conditionMapping(): array
    {
        if (self::$conditionMapping !== null) {
            return self::$conditionMapping;
        }

        $mapping = app()->bound('config') ? config('opnform.condition_mapping') : null;

        if (! is_array($mapping)) {
            $path = dirname(__DIR__, 5) . '/resources/data/open_filters.json';
            $mapping = is_file($path)
                ? json_decode((string) file_get_contents($path), true)
                : [];
        }

        return self::$conditionMapping = is_array($mapping) ? $mapping : [];
    }

    public function __construct(
        private readonly string $mode = PresentationRules::MODE_CLASSIC,
        private readonly ?GeneratedFormCapabilities $capabilities = null,
        private readonly string $authorPrompt = '',
    ) {
    }

    public static function make(array $params = []): self
    {
        return new self(
            $params['presentation_style'] ?? PresentationRules::MODE_CLASSIC,
            GeneratedFormCapabilities::fromParams($params),
            $params['author_prompt'] ?? '',
        );
    }

    private function capabilities(): GeneratedFormCapabilities
    {
        return $this->capabilities ?? GeneratedFormCapabilities::unrestricted();
    }

    /**
     * Sanitize a full blueprint: blocks first (which builds the ref map), then
     * the formulas and logic that depend on that map, then form-level settings.
     */
    public function sanitize(array $blueprint): array
    {
        $blueprint['properties'] = $this->sanitizeBlocks(
            Arr::get($blueprint, 'properties', [])
        );

        // Formulas and logic reference other blocks, so they can only be
        // resolved once every block has an id.
        $blueprint['properties'] = array_map(
            fn (array $block): array => $this->resolveReferences($block),
            $blueprint['properties']
        );

        return AiRichText::form($this->sanitizeSettings($this->sanitizeNotifications($blueprint)));
    }

    /**
     * Point the respondent-confirmation notification at a real email block.
     *
     * The generator names the block by ref, but by the time these notifications
     * are turned into integrations - after the form is saved - only ids exist.
     * Resolving it here, while the ref map is still in hand, keeps the choice of
     * *which* email field to reply to (a form can have several).
     */
    private function sanitizeNotifications(array $blueprint): array
    {
        $notifications = $blueprint['notifications'] ?? null;

        if (! is_array($notifications)) {
            unset($blueprint['notifications']);

            return $blueprint;
        }

        $notifications = array_map(
            fn ($section) => is_array($section) ? $this->stripNulls($section) : $section,
            $notifications
        );

        $ref = Arr::get($notifications, 'respondent_confirmation.email_field_ref');
        $targetId = is_string($ref) ? ($this->refToId[Str::snake($ref)] ?? null) : null;
        $target = $targetId === null ? null : ($this->blocksById[$targetId] ?? null);

        if ($target === null || ($target['type'] ?? null) !== 'email') {
            // Without a real email field there is nowhere to send a confirmation.
            unset($notifications['respondent_confirmation']);
        } else {
            $notifications['respondent_confirmation']['email_field_id'] = $targetId;
            unset($notifications['respondent_confirmation']['email_field_ref']);
        }

        foreach (['owner_notification', 'respondent_confirmation'] as $section) {
            $copy = $notifications[$section] ?? null;
            if (! is_array($copy) || ! filled($copy['subject'] ?? null) || ! filled($copy['email_content'] ?? null)) {
                unset($notifications[$section]);
            }
        }

        if ($notifications === []) {
            unset($blueprint['notifications']);

            return $blueprint;
        }

        $blueprint['notifications'] = $notifications;

        return $blueprint;
    }

    /**
     * Decide whether a generated form is one page or several
     * ({@see FormPaginationPolicy}), and forget the page breaks it drops so
     * the logic stage cannot be offered a block that is no longer there.
     *
     * Only whole-form generation calls this. A form the author is editing,
     * or one converted from their own document template, keeps the pages it
     * was given.
     */
    public function paginate(array $blueprint): array
    {
        $before = is_array($blueprint['properties'] ?? null) ? $blueprint['properties'] : [];
        $after = FormPaginationPolicy::apply($before, $this->authorPrompt, $this->mode);

        $kept = array_fill_keys(array_column($after, 'id'), true);
        foreach ($before as $block) {
            $id = is_array($block) ? ($block['id'] ?? null) : null;
            if (is_string($id) && ! isset($kept[$id])) {
                unset($this->blocksById[$id]);
                $ref = array_search($id, $this->refToId, true);
                if ($ref !== false) {
                    unset($this->refToId[$ref]);
                }
            }
        }

        $blueprint['properties'] = $after;

        return $blueprint;
    }

    /**
     * The ref -> uuid map built during the last `sanitize()` call, used by the
     * later generation stages to point logic and integrations at real block ids.
     */
    public function refMap(): array
    {
        return $this->refToId;
    }

    /**
     * Formy: register blocks that already live in a form, so a later
     * `sanitizeIncomingBlocks()` call can resolve references against them.
     *
     * Whole-form generation starts from nothing, so every block it sees is one
     * it just invented. Chat editing starts from a form the user has been
     * working on: a formula the model writes may point at a block that existed
     * long before this turn, and the ref it uses for that block is one *we*
     * handed it, not one it made up. Seeding both maps up front is what lets
     * `rewriteFormula()` and `sanitizeCondition()` find those blocks.
     *
     * @param array<string, array> $blocksByRef ref => block, each block carrying its real `id`
     */
    public function seedExistingBlocks(array $blocksByRef): void
    {
        foreach ($blocksByRef as $ref => $block) {
            $id = is_array($block) ? ($block['id'] ?? null) : null;

            if (! is_string($ref) || ! is_string($id)) {
                continue;
            }

            $this->refToId[Str::snake($ref)] = $id;
            $this->blocksById[$id] = $block;
            $this->seededBlocksById[$id] = $block;
        }
    }

    /**
     * Formy: sanitize blocks being merged into a form that already exists.
     *
     * Identical to the blueprint path except that a block arriving with a uuid
     * keeps it. That is not a convenience: every answer ever submitted is
     * stored under its block's id, so minting a fresh one for a field the user
     * asked to *rename* would silently orphan its responses. References are
     * resolved in a second pass, once every incoming block has an id, so two
     * blocks added in the same turn can refer to each other.
     *
     * @param array<int, array> $blocks
     * @return array<int, array>
     */
    public function sanitizeIncomingBlocks(array $blocks): array
    {
        return array_map(
            fn (array $block): array => $this->resolveReferences($block),
            $this->sanitizeBlocks($blocks, true)
        );
    }

    /**
     * The surviving blocks, each with its ref re-attached, as handed to the
     * logic stage. Only blocks that kept a usable ref can be referenced.
     */
    public function blocksForLogic(): array
    {
        $idToRef = array_flip($this->refToId);

        $blocks = [];
        foreach ($this->blocksById as $id => $block) {
            if (! isset($idToRef[$id])) {
                continue;
            }
            $blocks[] = ['ref' => $idToRef[$id]] + $block;
        }

        return $blocks;
    }

    /**
     * Attach logic produced by `GenerateFormLogicPrompt` to the blocks it names.
     *
     * Rules arrive keyed by ref and are re-validated here rather than trusted:
     * the logic stage sees a text summary of the form, so it can still pick an
     * operator the target type does not support or an action the block's own
     * configuration forbids.
     */
    public function applyLogic(array $blueprint, mixed $rules): array
    {
        if (! is_array($rules)) {
            return $blueprint;
        }

        // A block holds at most one logic object, but a model asked to branch a
        // form will happily emit several rules for the same target. Collect all
        // of them so an invalid later rule cannot discard a valid earlier one.
        $byRef = [];
        foreach ($rules as $rule) {
            $ref = is_array($rule) ? ($rule['ref'] ?? null) : null;
            if (is_string($ref)) {
                $byRef[Str::snake($ref)][] = $rule;
            }
        }

        // Where each block sits, so a condition can be held to the blocks
        // before the one it controls. Hidden fields are filled from the URL,
        // not by the respondent, so their position does not matter.
        $this->logicPositions = [];
        foreach ($blueprint['properties'] ?? [] as $index => $block) {
            if (is_array($block) && is_string($block['id'] ?? null)) {
                $this->logicPositions[$block['id']] = ($block['hidden'] ?? false) === true ? -1 : $index;
            }
        }

        try {
            $blueprint['properties'] = array_map(function (array $block) use ($byRef): array {
                $ref = array_search($block['id'], $this->refToId, true);
                $candidates = $ref === false ? [] : ($byRef[$ref] ?? []);
                $kept = null;

                foreach ($candidates as $rule) {
                    $rule['actions'] = self::revealRequiredAnswer($block, $rule['actions'] ?? []);
                    $candidate = self::conditionalBaseState($block, $rule['actions']);
                    if ($candidate === null) {
                        continue;
                    }
                    $logic = $this->sanitizeLogic($rule, $candidate);

                    if ($logic === null) {
                        continue;
                    }

                    $candidate = self::conditionalBaseState($block, $logic['actions']);
                    if ($candidate === null || $this->sanitizeActions($logic['actions'], $candidate, isset($logic['skipTo'])) !== $logic['actions']) {
                        continue;
                    }

                    if ($kept === null) {
                        $kept = $candidate;
                        $kept['logic'] = $logic;

                        continue;
                    }

                    // "Show the discount for students" and "show it for
                    // pensioners" are one rule with two reasons. Keeping only
                    // the first would hide the field from everyone the second
                    // was written for.
                    if (self::sameActions($kept['logic'], $logic)) {
                        $kept['logic']['conditions'] = self::eitherOf($kept['logic']['conditions'], $logic['conditions']);
                    }
                }

                return $kept ?? $block;
            }, $blueprint['properties'] ?? []);
        } finally {
            $this->logicPositions = [];
        }

        return $blueprint;
    }

    /**
     * "Show when" on a required field: a hidden field cannot be required
     * outright, so the requirement moves to the moment the field appears.
     * Without this the rule fails the action check and is dropped, leaving an
     * irrelevant question that every respondent must answer.
     */
    private static function revealRequiredAnswer(array $block, mixed $actions): mixed
    {
        if (! is_array($actions)
            || ($block['required'] ?? false) !== true
            || ! in_array('show-block', $actions, true)
            || in_array('make-it-optional', $actions, true)
            || in_array('require-answer', $actions, true)) {
            return $actions;
        }

        $actions[] = 'require-answer';

        return $actions;
    }

    private static function sameActions(array $a, array $b): bool
    {
        $left = $a['actions'];
        $right = $b['actions'];
        sort($left);
        sort($right);

        return $left === $right && ! isset($a['skipTo']) && ! isset($b['skipTo']);
    }

    /**
     * Join two condition trees under OR, flattening OR groups and lone
     * conditions so the result stays one level deep where it can.
     */
    private static function eitherOf(array $first, array $second): array
    {
        $children = [];
        foreach ([$first, $second] as $tree) {
            $treeChildren = $tree['children'] ?? [];
            if (($tree['operatorIdentifier'] ?? null) === 'or' || count($treeChildren) === 1) {
                array_push($children, ...$treeChildren);
            } else {
                $children[] = $tree;
            }
        }

        return ['operatorIdentifier' => 'or', 'children' => $children];
    }

    /**
     * Conditional actions need the opposite default state to have an effect:
     * "show when" on an already-visible field otherwise never hides anything.
     */
    private static function conditionalBaseState(array $block, mixed $actions): ?array
    {
        if (! is_array($actions)) {
            return null;
        }
        foreach ([
            'hidden' => ['show-block', 'hide-block'],
            'required' => ['make-it-optional', 'require-answer'],
            'disabled' => ['enable-block', 'disable-block'],
        ] as $setting => [$whenTrue, $whenFalse]) {
            $hasTrue = in_array($whenTrue, $actions, true);
            $hasFalse = in_array($whenFalse, $actions, true);
            if ($hasTrue && $hasFalse) {
                return null;
            }
            if ($hasTrue || $hasFalse) {
                $block[$setting] = $hasTrue;
            }
        }

        return $block;
    }

    private function sanitizeBlocks(mixed $blocks, bool $preserveIds = false): array
    {
        if (! is_array($blocks)) {
            return [];
        }

        $sanitized = [];
        // Refs already handed out to blocks this sanitizer knows about. Empty on
        // the blueprint path; on the chat-edit path it holds every ref the model
        // was shown, so an incoming block cannot claim one and silently redirect
        // a formula that pointed at the original.
        $usedRefs = array_fill_keys(array_keys($this->refToId), true);

        foreach ($blocks as $block) {
            if (! is_array($block)) {
                continue;
            }

            // `core` holds the settings shared by every type; flatten it before
            // anything else so the rest of the pipeline sees a flat block.
            if (is_array($block['core'] ?? null)) {
                $block = array_merge($block, $block['core']);
            }
            unset($block['core']);

            $type = $block['type'] ?? null;
            if (! is_string($type) || FormFieldSchemas::typeForRef($this->refForType($type)) === null) {
                continue;
            }

            $block = $this->stripNulls($block);
            // Formy: an incoming block that already carries a real id belongs to
            // a form the user is editing, and its id is the key its submissions
            // are stored under. Only a genuinely new block gets a fresh one.
            $existingId = $preserveIds && is_string($block['id'] ?? null) && $block['id'] !== ''
                ? $block['id']
                : null;
            $block['id'] = $existingId ?? Str::uuid()->toString();
            $block['type'] = $type;

            $ref = $this->normalizeRef($block['ref'] ?? null, $usedRefs);
            unset($block['ref']);
            if ($ref !== null) {
                $usedRefs[$ref] = true;
                $this->refToId[$ref] = $block['id'];
            }

            $block = $this->nameBlock($block, $type);
            $block = $this->sanitizeBlock($block, $type);

            // A sanitizer step can reject a block outright (a choice field with
            // no options, for instance) by returning an empty array.
            if ($block === []) {
                unset($this->refToId[$ref], $usedRefs[$ref]);
                continue;
            }

            $block = AiRichText::block($block);
            $this->blocksById[$block['id']] = $block;
            $sanitized[] = $block;
        }

        return $sanitized;
    }

    private function refForType(string $type): string
    {
        foreach (FormFieldSchemas::PROPERTY_REFS as $ref) {
            if (FormFieldSchemas::typeForRef($ref) === $type) {
                return $ref;
            }
        }

        return '';
    }

    /**
     * Refs are the model's own handle for a block. They must be unique ASCII
     * identifiers because they end up in formulas; a Hebrew or duplicated ref
     * would silently break every reference pointing at it.
     */
    private function normalizeRef(mixed $ref, array $used): ?string
    {
        if (! is_string($ref)) {
            return null;
        }

        $ref = Str::snake(preg_replace('/[^A-Za-z0-9_ ]/', '', $ref) ?? '');

        if ($ref === '' || isset($used[$ref])) {
            return null;
        }

        return $ref;
    }

    /**
     * A stand-in label for a block the model left unnamed. These must be Hebrew:
     * `name` is user-facing copy, so `HebrewUserCopyGuard` rejects the whole
     * generation over a Latin one - and the block's ref is ASCII by
     * construction, so it cannot be borrowed here.
     */
    private const FALLBACK_NAMES = [
        'nf-text' => 'טקסט',
        'nf-divider' => 'קו מפריד',
        'nf-image' => 'תמונה',
        'nf-code' => 'קוד',
        'nf-page-break' => 'מעבר עמוד',
        'nf-video' => 'סרטון',
        'nf-audio' => 'אודיו',
    ];

    /**
     * `name` is a required string with no minimum length, so an empty one is
     * legal to the schema and rejected by `CorePropertyValidator` for every
     * block type. Substitute a label rather than dropping the block: for a
     * divider or a heading, a generic name beats a hole in the form.
     */
    private function nameBlock(array $block, string $type): array
    {
        $name = is_scalar($block['name'] ?? null) ? trim((string) $block['name']) : '';
        $block['name'] = $name !== '' ? $name : (self::FALLBACK_NAMES[$type] ?? 'שדה');

        return $block;
    }

    private function sanitizeBlock(array $block, string $type): array
    {
        if (str_starts_with($type, self::LAYOUT_PREFIX)) {
            return $this->sanitizeLayoutBlock($block, $type);
        }

        $block = $this->stripUnavailableFlags($block);
        $block = $this->sanitizeSignatureStamp($block, $type);
        $block = $this->sanitizeWidth($block);
        $block = $this->sanitizeCharLimit($block);
        $block = $this->sanitizeChoices($block, $type);
        $block = $this->sanitizeNumericBounds($block, $type);
        $block = $this->sanitizeFiles($block, $type);
        $block = $this->sanitizeChatSettings($block, $type);
        $block = $this->sanitizeAutoNumber($block, $type);
        $block = $this->sanitizeRepeater($block, $type);
        $block = $this->sanitizeMatrix($block, $type);

        if ($block === []) {
            return [];
        }

        $block = $this->applyExclusiveFlags($block, $type);
        $block = $this->sanitizePrefill($block, $type);

        if ($block === []) {
            return [];
        }

        // A generated id is written by the server after validation, so the
        // field has nothing to ask. The editor hides it and locks it hidden.
        if ($type === 'text'
            && (($block['generates_uuid'] ?? false) === true || ($block['generates_auto_increment_id'] ?? false) === true)) {
            $block['hidden'] = true;
        }

        // A hidden field the respondent never sees cannot also be required:
        // the form would be unsubmittable with no way to fix it.
        if (($block['hidden'] ?? false) === true) {
            $block['required'] = false;
            $block['disabled'] = false;
        }

        return $block;
    }

    /**
     * "חתימה וחותמת" is a setting of the signature field alone, and one of
     * three values. Anything else is dropped so the field's own default, no
     * stamp, applies.
     */
    private function sanitizeSignatureStamp(array $block, string $type): array
    {
        if (array_key_exists('signature_stamp', $block)
            && ($type !== 'signature' || ! in_array($block['signature_stamp'], ['off', 'optional', 'required'], true))) {
            unset($block['signature_stamp']);
        }

        return $block;
    }

    private function sanitizeAutoNumber(array $block, string $type): array
    {
        if ($type !== 'text' || ($block['generates_auto_increment_id'] ?? false) !== true
            || ! $this->capabilities()->allowsFieldFlag('generates_auto_increment_id')) {
            unset($block['auto_increment_prefix'], $block['auto_increment_min_digits']);

            return $block;
        }

        if (array_key_exists('auto_increment_prefix', $block)) {
            $prefix = AutoNumberFormat::normalizePrefix($block['auto_increment_prefix']);
            if ($prefix === null) {
                unset($block['auto_increment_prefix']);
            } elseif (AutoNumberFormat::isValidPrefix($prefix)) {
                $block['auto_increment_prefix'] = $prefix;
            } else {
                unset($block['auto_increment_prefix']);
            }
        }

        if (array_key_exists('auto_increment_min_digits', $block)) {
            $digits = AutoNumberFormat::normalizeMinDigits($block['auto_increment_min_digits']);
            if ($digits === null || ! AutoNumberFormat::isValidMinDigits($digits)) {
                unset($block['auto_increment_min_digits']);
            } else {
                $block['auto_increment_min_digits'] = $digits;
            }
        }

        return $block;
    }

    /**
     * Drop the paid field flags the account's plan does not include.
     *
     * Removed rather than set to `false` so the field carries no opinion at all
     * and the form's own default applies. The flags are absent from the schema
     * of a gated account only in principle — `FormFieldSchemas` advertises them
     * unconditionally — so this is where the guarantee actually holds, and it
     * covers the fields prompt and the form chat as well as generation.
     */
    private function stripUnavailableFlags(array $block): array
    {
        foreach ($this->capabilities()->blockedFieldFlags() as $flag) {
            unset($block[$flag]);
        }

        return $block;
    }

    /**
     * Bring a generated repeatable group into the one shape every consumer
     * reads, or drop it.
     *
     * Dropping matters more than fixing here. A group is only ever generated
     * because the author asked for something repeated, so a group that arrives
     * unusable — no children, or none of a type that can repeat — is better
     * removed than saved as an empty box the author has to discover and
     * delete. The alternative is a form whose central question is a control
     * that does nothing.
     *
     * Children get real ids because a child id is the key its answers are
     * stored under, and the same key the spreadsheet column and the export
     * header are derived from. A child that reaches storage without one has
     * answers that can never be read back.
     */
    private function sanitizeRepeater(array $block, string $type): array
    {
        if ($type !== RepeaterSchema::TYPE) {
            return $block;
        }

        if (! $this->capabilities()->allowsFieldType(RepeaterSchema::TYPE)) {
            return [];
        }

        $group = is_array($block['repeater'] ?? null) ? $block['repeater'] : [];

        // The model is given one nested object to fill; storage keeps the
        // settings beside the fields. Lift them rather than teaching the model
        // a shape that exists for historical reasons.
        foreach (['min_entries', 'max_entries', 'add_label', 'entry_label'] as $key) {
            if (array_key_exists($key, $group)) {
                $block[$key] = $group[$key];
                unset($group[$key]);
            }
        }

        $fields = [];
        $usedIds = [];
        $childRefs = [];
        $existingIds = array_fill_keys(array_column(
            RepeaterSchema::childFields($this->blocksById[$block['id']] ?? []),
            'id',
        ), true);

        foreach (is_array($group['fields'] ?? null) ? $group['fields'] : [] as $child) {
            if (! is_array($child) || count($fields) >= RepeaterSchema::MAX_CHILD_FIELDS) {
                continue;
            }

            $ref = $this->normalizeRef($child['ref'] ?? null, $childRefs);
            $child = $this->sanitizeRepeaterChild($child, $usedIds, $existingIds);

            if ($child !== []) {
                $usedIds[$child['id']] = true;
                $fields[] = $child;
                if ($ref !== null) {
                    $childRefs[$ref] = $child['id'];
                }
            }
        }

        if ($fields === []) {
            return [];
        }

        $block['repeater'] = ['fields' => $fields];
        if (RepeaterSchema::usesScopedContract($block)) {
            $block['repeater']['version'] = RepeaterSchema::CONTRACT_VERSION;
        }
        $this->repeaterRefsById[$block['id']] = $childRefs;

        // Clamped by the one contract that owns these bounds, so a generated
        // group can never be looser than one an owner could build by hand.
        $config = RepeaterSchema::config($block);
        $block['min_entries'] = $config['min_entries'];
        $block['max_entries'] = $config['max_entries'];

        foreach (['add_label', 'entry_label'] as $key) {
            if ($config[$key] === null) {
                unset($block[$key]);
            } else {
                $block[$key] = $config[$key];
            }
        }

        return $block;
    }

    /**
     * One child question, reduced to the closed set a group can hold.
     *
     * @param  array<string, bool>  $usedIds
     */
    private function sanitizeRepeaterChild(array $child, array $usedIds, array $existingIds): array
    {
        $childType = $child['type'] ?? null;
        $name = trim((string) ($child['name'] ?? ''));

        if (! is_string($childType) ||
            ! in_array($childType, RepeaterSchema::ALLOWED_CHILD_TYPES, true) ||
            $name === '') {
            return [];
        }

        $sanitized = ['type' => $childType, 'name' => $name];

        foreach (RepeaterSchema::ALLOWED_CHILD_KEYS as $key) {
            if ($key === 'id' || $key === 'type' || $key === 'name' || ! array_key_exists($key, $child)) {
                continue;
            }

            if ($child[$key] !== null) {
                $sanitized[$key] = $child[$key];
            }
        }

        if ($childType === 'select') {
            $options = $this->normalizeOptions($sanitized['select']['options'] ?? []);

            // A choice with nothing to choose from is not a question.
            if ($options === []) {
                return [];
            }

            $sanitized['select'] = ['options' => $options];
        } else {
            unset($sanitized['select'], $sanitized['allow_creation']);
        }

        $sanitized = $this->sanitizeWidth($sanitized);

        if ($childType === 'computed' || RepeaterSchema::flag($sanitized['hidden'] ?? false)) {
            $sanitized['required'] = false;
        }
        if ($childType === 'computed') {
            unset($sanitized['prefill']);
        }

        // Answers and formulas belong to an existing child id, never to its
        // position. Only ids already owned by this group may survive an edit.
        $id = $child['id'] ?? null;
        if (! is_string($id) || ! isset($existingIds[$id]) || isset($usedIds[$id])) {
            do {
                $id = Str::uuid()->toString();
            } while (isset($usedIds[$id]));
        }

        return ['id' => $id] + $sanitized;
    }

    /**
     * The keys a layout block keeps. Layout blocks carry copy and alignment
     * only; validation flags on them are meaningless and confuse the editor's
     * settings panel.
     */
    public static function layoutBlockKeys(string $type): array
    {
        $allowed = ['id', 'type', 'name', 'width', 'align', 'content', 'hidden'];

        return match ($type) {
            'nf-page-break' => array_merge($allowed, ['next_btn_text', 'previous_btn_text']),
            'nf-image' => array_merge($allowed, ['image_block']),
            'nf-video' => array_merge($allowed, ['video_block']),
            'nf-audio' => array_merge($allowed, ['audio_block']),
            default => $allowed,
        };
    }

    /**
     * The copy from a raw generated block that will actually reach a
     * respondent, for callers that judge a block by what it says.
     *
     * Blocks arrive with `core` still nested and carry keys that never render:
     * `ref` is the model's internal handle, and a layout block drops `help`,
     * `placeholder` and friends entirely. Reading those would mean acting on
     * words nobody ever sees.
     */
    public static function renderedCopy(array $block): array
    {
        if (is_array($block['core'] ?? null)) {
            $block = array_merge($block, $block['core']);
        }
        unset($block['core'], $block['ref']);

        $type = is_string($block['type'] ?? null) ? $block['type'] : '';

        return str_starts_with($type, self::LAYOUT_PREFIX)
            ? Arr::only($block, self::layoutBlockKeys($type))
            : $block;
    }

    private function sanitizeLayoutBlock(array $block, string $type): array
    {
        $allowed = self::layoutBlockKeys($type);

        $block = Arr::only($block, $allowed);

        if (isset($block['align']) && ! in_array($block['align'], ['left', 'center', 'right', 'justify'], true)) {
            unset($block['align']);
        }

        // Media blocks are useless without a source, and the model cannot upload
        // one - drop the block rather than render an empty placeholder.
        foreach (['nf-video' => 'video_block', 'nf-audio' => 'audio_block', 'nf-image' => 'image_block'] as $mediaType => $key) {
            if ($type === $mediaType && ! filter_var($block[$key] ?? null, FILTER_VALIDATE_URL)) {
                return [];
            }
        }

        return $this->sanitizeWidth($block);
    }

    private function sanitizeWidth(array $block): array
    {
        $widths = ['full', '1/2', '1/3', '2/3', '1/4', '3/4'];

        // Focused mode renders one full-width question per step, so any width
        // the model picked would be ignored at best and misleading at worst.
        if ($this->mode === PresentationRules::MODE_FOCUSED) {
            unset($block['width']);

            return $block;
        }

        if (isset($block['width']) && ! in_array($block['width'], $widths, true)) {
            unset($block['width']);
        }

        return $block;
    }

    /**
     * Reduce options to the exact shape the editor produces.
     *
     * SelectOptionsPropertyValidator rejects an option with a blank id, and the
     * editor derives the id from the name (FieldOptions.vue), so the same rule
     * is applied here rather than trusting the model to supply one. Duplicate
     * names are dropped because they are indistinguishable to the respondent
     * and would make a logic condition ambiguous.
     */
    private function normalizeOptions(array $options): array
    {
        $normalized = [];

        foreach ($options as $option) {
            if (! is_array($option)) {
                continue;
            }

            $name = is_scalar($option['name'] ?? null) ? trim((string) $option['name']) : '';

            if ($name === '') {
                continue;
            }

            if (isset($normalized[$name])) {
                continue;
            }

            $id = is_scalar($option['id'] ?? null) ? trim((string) $option['id']) : '';

            if ($id === '') {
                $id = $name;
            }

            // Two different options must never share an id; the second one
            // gets a suffix rather than overwriting the first.
            $usedIds = array_column($normalized, 'id');
            $base = $id;
            for ($n = 2; in_array($id, $usedIds, true); $n++) {
                $id = $base . '-' . $n;
            }

            $normalized[$name] = ['name' => $name, 'id' => $id];
        }

        return array_values($normalized);
    }

    /**
     * A matrix is answered row by row, keyed by the row's label. An empty
     * list leaves nothing to answer, and a repeated label makes two rows
     * share one answer.
     */
    private function sanitizeMatrix(array $block, string $type): array
    {
        if ($type !== 'matrix') {
            return $block;
        }

        foreach (['rows', 'columns'] as $key) {
            $labels = is_array($block[$key] ?? null) ? $block[$key] : [];
            $labels = array_values(array_unique(array_filter(
                array_map(static fn ($label) => is_scalar($label) ? trim((string) $label) : '', $labels),
                static fn (string $label): bool => $label !== '',
            )));

            if ($labels === []) {
                return [];
            }

            $block[$key] = $labels;
        }

        return $block;
    }

    /**
     * Hold a generated prefill to what the field can actually submit. A choice
     * answer is an option's name (a list of them for multi-select), and a
     * date field in hours-only or range mode cannot take a single day. A
     * prefill the server would reject leaves a hidden field unsubmittable.
     */
    private function sanitizePrefill(array $block, string $type): array
    {
        if (! array_key_exists('prefill', $block) || $block['prefill'] === null) {
            return $block;
        }

        $prefill = $block['prefill'];

        if (in_array($type, ['select', 'multi_select'], true)) {
            $wanted = is_array($prefill) ? $prefill : (is_scalar($prefill) ? [$prefill] : []);
            if ($type === 'multi_select' && is_string($prefill) && ! $this->optionName($block, $type, $prefill)) {
                $wanted = explode(',', $prefill);
            }

            $names = array_values(array_unique(array_filter(array_map(
                fn ($value) => is_scalar($value) ? $this->optionName($block, $type, (string) $value) : null,
                $wanted,
            ))));

            if ($names === []) {
                unset($block['prefill']);
            } else {
                $block['prefill'] = $type === 'select' ? $names[0] : $names;
            }

            return $block;
        }

        if ($type === 'date' && (($block['time_only'] ?? false) === true || ($block['date_range'] ?? false) === true)) {
            unset($block['prefill']);
        }

        return $block;
    }

    private function optionName(array $block, string $type, string $value): ?string
    {
        $value = trim($value);

        foreach (['name', 'id'] as $key) {
            foreach ($block[$type]['options'] ?? [] as $option) {
                if (trim((string) ($option[$key] ?? '')) === $value && $value !== '') {
                    return $option['name'];
                }
            }
        }

        return null;
    }

    /**
     * The schema has to accept a string here, because the model reaches for
     * "no limit" or an empty string when it means "leave it alone".
     * `TypePropertyValidator` wants a whole number of at least 1, so drop
     * anything else and let the app's own default apply.
     */
    private function sanitizeCharLimit(array $block): array
    {
        if (! array_key_exists('max_char_limit', $block)) {
            return $block;
        }

        $limit = $block['max_char_limit'];
        $isWholeNumber = is_int($limit)
            || (is_string($limit) && preg_match('/^-?\d+$/', $limit) === 1);

        if (! $isWholeNumber || (int) $limit < 1) {
            unset($block['max_char_limit']);
        }

        return $block;
    }

    private function sanitizeChoices(array $block, string $type): array
    {
        if (! in_array($type, ['select', 'multi_select'], true)) {
            return $block;
        }

        $options = Arr::get($block, $type . '.options', []);
        $options = is_array($options) ? $this->normalizeOptions($options) : [];

        if ($options === []) {
            // A choice field with no options cannot be answered at all.
            return [];
        }

        $block[$type]['options'] = $options;
        $count = count($options);

        foreach (['min_selection', 'max_selection'] as $key) {
            if (! isset($block[$key])) {
                continue;
            }
            if (! is_int($block[$key]) || $block[$key] < 1 || $block[$key] > $count) {
                unset($block[$key]);
            }
        }

        if (isset($block['min_selection'], $block['max_selection']) && $block['min_selection'] > $block['max_selection']) {
            unset($block['min_selection']);
        }

        // Selection ranges only make sense when several answers are allowed.
        if ($type === 'select') {
            unset($block['min_selection'], $block['max_selection']);
        }

        return $block;
    }

    private function sanitizeNumericBounds(array $block, string $type): array
    {
        $pairs = [
            'scale' => ['scale_min_value', 'scale_max_value', 'scale_step_value'],
            'slider' => ['slider_min_value', 'slider_max_value', 'slider_step_value'],
        ];

        if (isset($pairs[$type])) {
            [$min, $max, $step] = $pairs[$type];
            if (isset($block[$min], $block[$max]) && $block[$min] >= $block[$max]) {
                unset($block[$min], $block[$max], $block[$step]);
            } elseif (isset($block[$step]) && (! is_numeric($block[$step]) || $block[$step] <= 0)) {
                // Removed, the renderer would fall back to a step of its own
                // and the editor would reset the bounds along with it.
                $block[$step] = 1;
            }

            // A scale draws one button per value; the editor widens the step
            // past 20 of them, and the renderer stops drawing at 100.
            if ($type === 'scale' && isset($block[$min], $block[$max])
                && is_numeric($block[$min]) && is_numeric($block[$max])) {
                $range = $block[$max] - $block[$min];
                $stepValue = is_numeric($block[$step] ?? null) ? $block[$step] : 1;
                if (floor($range / $stepValue) + 1 > self::MAX_SCALE_STEPS) {
                    $block[$step] = (int) ceil($range / (self::MAX_SCALE_STEPS - 1));
                }
            }
        }

        if ($type === 'number' && isset($block['min_value'], $block['max_value'])
            && $block['min_value'] > $block['max_value']) {
            unset($block['min_value'], $block['max_value']);
        }

        if ($type === 'rating' && isset($block['rating_max_value'])) {
            if (! is_int($block['rating_max_value']) || $block['rating_max_value'] < 1) {
                unset($block['rating_max_value']);
            } else {
                $block['rating_max_value'] = min($block['rating_max_value'], self::MAX_RATING_STARS);
            }
        }

        return $block;
    }

    private function sanitizeFiles(array $block, string $type): array
    {
        if ($type !== 'files') {
            return $block;
        }

        if (isset($block['max_file_size'])) {
            $size = (int) $block['max_file_size'];
            $block['max_file_size'] = max(1, min($size, self::MAX_FILE_SIZE_MB));
        }

        if (isset($block['allowed_file_types'])) {
            // Stored as a comma-separated extension list; the model tends to add
            // dots, spaces or MIME types.
            $types = collect(explode(',', (string) $block['allowed_file_types']))
                ->map(fn ($t) => strtolower(trim((string) $t, " \t.")))
                ->filter(fn ($t) => $t !== '' && preg_match('/^[a-z0-9]{1,10}$/', $t))
                ->unique()
                ->values();

            if ($types->isEmpty()) {
                unset($block['allowed_file_types']);
            } else {
                $block['allowed_file_types'] = $types->implode(',');
            }
        }

        return $block;
    }

    /**
     * The field settings only the chat editor writes
     * (`FormFieldSchemas::FIELD_SETTINGS`), kept when they have the shape the
     * field editor stores and dropped otherwise. Whether one may be stored on
     * this particular field — a remembered value on a hidden field, a mask on
     * a multi-line one — is judged on the finished block by
     * `FormChatFieldSettings`, which can say which setting it was.
     */
    private function sanitizeChatSettings(array $block, string $type): array
    {
        if (array_key_exists('remember_on_device', $block)
            && (! is_bool($block['remember_on_device'])
                || ! in_array($type, ['text', 'email', 'phone_number', 'select'], true))) {
            unset($block['remember_on_device']);
        }

        if (array_key_exists('input_mask', $block)) {
            $mask = $block['input_mask'];
            if ($type !== 'text' || ! is_string($mask) || trim($mask) === '') {
                unset($block['input_mask']);
            }
        }

        if (array_key_exists('time_format', $block)
            && ($type !== 'date' || ! in_array($block['time_format'], ['12', '24'], true))) {
            unset($block['time_format']);
        }

        if (array_key_exists('unavailable_countries', $block)) {
            $codes = $block['unavailable_countries'];
            if ($type !== 'phone_number' || ! is_array($codes) || ! array_is_list($codes)
                || array_filter($codes, static fn (mixed $code): bool => ! is_string($code)) !== []) {
                unset($block['unavailable_countries']);
            }
        }

        // Never stored: `FormChatFieldSettings::normalizeRequest()` has
        // already turned it into `unavailable_countries`.
        unset($block['allowed_countries']);

        return $block;
    }

    /** @return list<string> */
    public static function exclusiveFlagConflicts(array $block): array
    {
        $type = is_string($block['type'] ?? null) ? $block['type'] : '';
        $conflicts = [];
        foreach (self::EXCLUSIVE_FLAGS[$type] ?? [] as $group) {
            // Match the renderer's JavaScript truthiness without rewriting
            // legacy values. Even the non-empty string "0" is enabled there.
            $enabled = array_filter(
                $group,
                static fn (string $flag): bool =>
                ! in_array($block[$flag] ?? null, [null, false, 0, 0.0, ''], true),
            );
            if (count($enabled) > 1) {
                $conflicts[] = implode(',', $enabled);
            }
        }

        return $conflicts;
    }

    private function applyExclusiveFlags(array $block, string $type): array
    {
        foreach ([...self::EXCLUSIVE_FLAGS[$type] ?? [], ...self::RESOLVED_FLAGS[$type] ?? []] as $group) {
            $seen = false;
            foreach ($group as $flag) {
                if (($block[$flag] ?? false) !== true) {
                    continue;
                }
                if ($seen) {
                    unset($block[$flag]);
                    continue;
                }
                $seen = true;
            }
        }

        return $block;
    }

    /**
     * Rewrite the `{ref}` placeholders the model writes into the `{uuid}` form
     * the formula engine resolves, and validate logic against the real blocks.
     */
    private function resolveReferences(array $block): array
    {
        if (RepeaterSchema::isRepeater($block)) {
            $children = RepeaterSchema::childFields($block);
            $childRefs = $this->repeaterRefsById[$block['id']] ?? [];
            $childBlocks = array_column($children, null, 'id');
            $storedChildren = array_column(
                RepeaterSchema::childFields($this->seededBlocksById[$block['id']] ?? []),
                null,
                'id',
            );
            $block['repeater']['fields'] = array_map(function ($child) use ($childRefs, $childBlocks, $storedChildren, $block) {
                if (($child['type'] ?? null) === 'computed' && is_string($child['formula'] ?? null)) {
                    $child['formula'] = $this->rewriteFormula(
                        $child['formula'],
                        $child['id'],
                        $childRefs,
                        $childBlocks,
                        $child['formula'] === ($storedChildren[$child['id']]['formula'] ?? null),
                    );
                }
                if (isset($child['show_when'])) {
                    $condition = $this->rewriteRepeaterShowWhen($child['show_when'], $block, $childRefs, $childBlocks);
                    if ($condition === null) {
                        unset($child['show_when']);
                        $child['required'] = false;
                    } else {
                        $child['show_when'] = $condition;
                    }
                }
                return $child;
            }, $children);
            $plan = RepeaterConditions::plan($block, array_values($this->blocksById));
            foreach ($block['repeater']['fields'] as &$child) {
                if (in_array($child['id'], $plan['invalid_ids'], true)) {
                    if (isset($child['show_when'])) {
                        unset($child['show_when']);
                        $child['required'] = false;
                    }
                    if ($child['type'] === 'computed') {
                        $child['formula'] = '';
                    }
                }
            }
            unset($child);
        }

        if (isset($block['formula']) && is_string($block['formula'])) {
            $block['formula'] = $this->rewriteFormula(
                $block['formula'],
                $block['id'],
                storedFormula: $block['formula'] === ($this->seededBlocksById[$block['id']]['formula'] ?? null),
            );
            if ($block['formula'] === '') {
                unset($block['formula']);
            }
        }

        if (isset($block['logic'])) {
            $logic = $this->sanitizeLogic($block['logic'], $block);
            if ($logic === null) {
                unset($block['logic']);
            } else {
                $block['logic'] = $logic;
            }
        }

        return $block;
    }

    private function rewriteRepeaterShowWhen(mixed $showWhen, array $group, array $childRefs, array $childBlocks): ?array
    {
        if (!is_array($showWhen) || ($showWhen['version'] ?? null) !== RepeaterConditions::VERSION
            || strlen(json_encode($showWhen, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) > RepeaterConditions::MAX_BYTES) {
            return null;
        }
        $valid = true;
        $count = 0;
        $reference = function ($ref) use (&$valid, $group, $childRefs, $childBlocks) {
            if (!is_array($ref) || !is_string($ref['id'] ?? null) || !in_array($ref['scope'] ?? null, ['item', 'form'], true)) {
                $valid = false;
                return $ref;
            }
            $item = $ref['scope'] === 'item';
            $owner = $ref['repeater_id'] ?? null;
            if ($owner !== null && !is_string($owner)) {
                $valid = false;
                return $ref;
            }
            if ((!$item && $owner !== null)
                || ($item && $owner !== null && $owner !== $group['id'] && ($this->refToId[Str::snake($owner)] ?? null) !== $group['id'])) {
                $valid = false;
            }
            $blocks = $item ? $childBlocks : $this->blocksById;
            $refs = $item ? $childRefs : $this->refToId;
            $id = isset($blocks[$ref['id']]) ? $ref['id'] : ($refs[Str::snake($ref['id'])] ?? null);
            $field = $blocks[$id] ?? null;
            if ($field === null || !RepeaterConditions::isSource($field)) {
                $valid = false;
                return $ref;
            }
            return ['id' => $id, 'type' => $field['type'], 'scope' => $ref['scope'], ...($item ? ['repeater_id' => $group['id']] : [])];
        };
        $rewrite = function ($node, int $depth = 0) use (&$rewrite, &$valid, &$count, $reference) {
            if (!is_array($node) || ++$count > 100 || $depth > 10) {
                $valid = false;
                return $node;
            }
            if (isset($node['operatorIdentifier'])) {
                if (!is_array($node['children'] ?? null)) {
                    $valid = false;
                    return $node;
                }
                $node['children'] = array_map(fn ($child) => $rewrite($child, $depth + 1), $node['children']);
                return $node;
            }
            if (!is_array($node['value'] ?? null)) {
                $valid = false;
                return $node;
            }
            $node['value']['property_meta'] = $reference($node['value']['property_meta'] ?? null);
            $node['identifier'] = $node['value']['property_meta']['id'] ?? '';
            if (is_array($node['value']['value'] ?? null) && isset($node['value']['value']['field_ref'])) {
                $node['value']['value']['field_ref'] = $reference($node['value']['value']['field_ref']);
            }
            return $node;
        };
        $conditions = $rewrite($showWhen['conditions'] ?? null);
        return $valid ? ['version' => RepeaterConditions::VERSION, 'conditions' => $conditions] : null;
    }

    private function rewriteFormula(string $formula, string $selfId, array $childRefs = [], array $childBlocks = [], bool $storedFormula = false): string
    {
        $unresolved = false;
        $referenceIds = $childRefs + $this->refToId;
        $referenceBlocks = $childBlocks + $this->blocksById;

        $formula = preg_replace_callback(
            '/\{([^{}]+)\}/',
            function (array $m) use (&$unresolved, $selfId, $referenceIds, $referenceBlocks, $storedFormula): string {
                $token = trim($m[1]);
                $id = $referenceIds[Str::snake($token)] ?? null;

                // Stored formulas already contain ids. New model formulas use
                // advertised refs, which may collide with legacy ids like b2.
                if ($storedFormula || Str::isUuid($token) || ($id === null && isset($referenceBlocks[$token]))) {
                    if (! isset($referenceBlocks[$token]) || $token === $selfId || ($referenceBlocks[$token]['type'] ?? null) === RepeaterSchema::TYPE) {
                        $unresolved = true;
                    }

                    return '{' . $token . '}';
                }

                // A group holds a list of entries, not a number. A formula
                // pointing at one has nothing to evaluate, and leaving it in
                // shows the respondent a broken total on a form that otherwise
                // works. Sibling cells are scalar references; a whole group
                // remains a list and cannot be used as a scalar.
                if ($id !== null && ($referenceBlocks[$id]['type'] ?? null) === RepeaterSchema::TYPE) {
                    $id = null;
                }

                // A formula referencing itself would recurse forever.
                if ($id === null || $id === $selfId) {
                    $unresolved = true;

                    return $m[0];
                }

                return '{' . $id . '}';
            },
            $formula
        ) ?? '';

        $formula = trim($formula);

        // Rewriting swaps every short ref for a 38-character uuid, so a formula
        // the model wrote well inside the cap can be pushed past it here. The
        // sanitizer must not be what breaks the save, so treat an over-long
        // result the same as an unresolved one.
        if (mb_strlen($formula) > self::MAX_FORMULA_LENGTH) {
            $unresolved = true;
        }

        // A half-resolved formula evaluates to nothing useful and shows an error
        // to the respondent, so drop it and leave the field for the user to fix.
        return $unresolved ? '' : $formula;
    }

    /**
     * Validate one block's logic against the real operator mapping and the
     * action rules in `LogicPropertyValidator`. An invalid child of an OR
     * group is dropped on its own, since the rule then fires for fewer
     * respondents rather than more. An invalid child of an AND group drops
     * the whole rule: without it the rule would fire for people it was
     * written to exclude.
     */
    private function sanitizeLogic(mixed $logic, array $block): ?array
    {
        if (! is_array($logic)) {
            return null;
        }

        // A skip is only meaningful on a page break that says where to go.
        $skipTo = ($block['type'] ?? null) === 'nf-page-break'
            && is_string($logic['skipTo'] ?? null)
            && $logic['skipTo'] !== ''
            ? $logic['skipTo']
            : null;

        $actions = $this->sanitizeActions(Arr::get($logic, 'actions', []), $block, $skipTo !== null);
        if ($actions === []) {
            return null;
        }

        $conditions = $this->sanitizeConditionGroup(Arr::get($logic, 'conditions'), $block['id']);
        if ($conditions === null) {
            return null;
        }

        $sanitized = [
            'conditions' => $conditions,
            'actions' => $actions,
        ];

        if ($skipTo !== null && in_array('skip-to-page', $actions, true)) {
            $sanitized['skipTo'] = $skipTo;
        }

        return $sanitized;
    }

    private function sanitizeConditionGroup(mixed $group, string $selfId, int $depth = 0): ?array
    {
        $operator = is_array($group) ? ($group['operatorIdentifier'] ?? null) : null;
        $children = is_array($group) ? ($group['children'] ?? null) : null;

        if ($depth > 5 || ! in_array($operator, ['and', 'or'], true) || ! is_array($children)) {
            return null;
        }

        $valid = [];
        foreach ($children as $child) {
            $condition = is_array($child) && array_key_exists('operatorIdentifier', $child)
                ? $this->sanitizeConditionGroup($child, $selfId, $depth + 1)
                : $this->sanitizeCondition($child, $selfId);

            if ($condition !== null) {
                $valid[] = $condition;
            } elseif ($operator === 'and') {
                return null;
            }
        }

        return $valid === [] ? null : ['operatorIdentifier' => $operator, 'children' => $valid];
    }

    private function sanitizeCondition(mixed $child, string $selfId): ?array
    {
        if (! is_array($child)) {
            return null;
        }

        $targetId = Arr::get($child, 'value.property_meta.id');

        // The generator knows blocks by their ref, not by the ids assigned here,
        // so accept either and resolve refs to the real block.
        if (is_string($targetId) && ! isset($this->blocksById[$targetId])) {
            $targetId = $this->refToId[Str::snake($targetId)] ?? $targetId;
        }

        $target = $this->blocksById[$targetId] ?? null;

        // A condition on the block it controls, or on a block that no longer
        // exists, can never evaluate - the runtime checker would just skip it.
        if ($target === null || $targetId === $selfId) {
            return null;
        }

        // A condition may only look back. One on a later question asks the
        // respondent to answer ahead of time, and two such rules on each
        // other hide both questions for good.
        $selfPosition = $this->logicPositions[$selfId] ?? null;
        $targetPosition = $this->logicPositions[$targetId] ?? null;
        if ($selfPosition !== null && $targetPosition !== null && $selfPosition >= 0 && $targetPosition > $selfPosition) {
            return null;
        }

        $operator = Arr::get($child, 'value.operator');
        $comparators = Arr::get(self::conditionMapping(), $target['type'] . '.comparators', []);

        // Submission lookups are custom validation, not logic: the browser
        // cannot evaluate them, so the two sides would disagree on visibility.
        if (! is_string($operator)
            || ! array_key_exists($operator, $comparators)
            || (bool) Arr::get($comparators, $operator . '.custom_validation_only', false)) {
            return null;
        }

        $formatType = Arr::get($comparators, $operator . '.format.type');
        $value = Arr::get($child, 'value.value');

        // Presence checks (`is_empty`, `is_checked`, ...) are encoded as a
        // literal `true`; anything else must actually carry a value.
        if ($formatType === 'enum' && Arr::get($comparators, $operator . '.format.values') === [true]) {
            $value = true;
        } elseif ($value === null || $value === '') {
            return null;
        }

        // `format.type` describes the editor's input widget; the validator
        // checks `expected_type`, and the two disagree for most comparators.
        // Hold the value to the key that actually decides whether it saves.
        $value = $this->coerceConditionValue(
            $value,
            Arr::get($comparators, $operator . '.expected_type'),
            $formatType
        );

        if ($value === null) {
            return null;
        }

        if ($value !== true) {
            [$operator, $value] = match ($target['type']) {
                'select', 'multi_select' => [$operator, $this->optionValue($target, $value)],
                'date' => self::calendarDayCondition($operator, $value),
                default => [$operator, $value],
            };

            if ($value === null) {
                return null;
            }
        }

        return [
            // The editor finds a rule's field by its identifier.
            'identifier' => $targetId,
            'value' => [
                'property_meta' => [
                    'id' => $targetId,
                    'type' => $target['type'],
                ],
                'operator' => $operator,
                'value' => $value,
            ],
        ];
    }

    /**
     * A choice answer is the option's name, which is what the runtime and the
     * editor compare against. A value naming an option's id is mapped to its
     * name; one naming no option at all can never match and is dropped,
     * unless respondents can write their own answer.
     */
    private function optionValue(array $target, mixed $value): mixed
    {
        if (! is_string($value) || str_contains($value, 'mention-field-id')) {
            return $value;
        }

        $type = $target['type'];
        $options = is_array($target[$type]['options'] ?? null) ? $target[$type]['options'] : [];
        $wanted = trim($value);

        foreach ($options as $option) {
            if (is_array($option) && trim((string) ($option['name'] ?? '')) === $wanted) {
                return $option['name'];
            }
        }

        foreach ($options as $option) {
            if (is_array($option) && trim((string) ($option['id'] ?? '')) === $wanted && is_string($option['name'] ?? null)) {
                return $option['name'];
            }
        }

        $openEnded = ($target['allow_other'] ?? false) === true || ($target['allow_creation'] ?? false) === true;

        return $openEnded && $wanted !== '' ? $wanted : null;
    }

    /**
     * A date answer is stored as local midnight with an offset
     * (`2026-10-17T00:00:00+03:00`) and compared as a string, so a bare day
     * from the model sorts before the very answer it names. Comparisons
     * against the next day give the result the author meant; equality with
     * a bare day can never hold, so it is dropped.
     *
     * @return array{0: string, 1: mixed}
     */
    private static function calendarDayCondition(string $operator, mixed $value): array
    {
        if (! is_string($value) || preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m) !== 1) {
            return [$operator, $value];
        }

        if (! checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
            return [$operator, null];
        }

        $nextDay = (new \DateTimeImmutable($value . ' 00:00:00', new \DateTimeZone('UTC')))->modify('+1 day')->format('Y-m-d');

        return match ($operator) {
            'equals' => [$operator, null],
            'on_or_before' => ['before', $nextDay],
            'after' => ['on_or_after', $nextDay],
            default => [$operator, $value],
        };
    }

    /**
     * Hold a condition value to `expected_type`, the key
     * `LogicPropertyValidator::valueHasCorrectType()` actually checks.
     *
     * Returns null when the value cannot be made to satisfy it, so the caller
     * drops the condition rather than shipping one that fails on save.
     *
     * @param mixed $expectedType the comparator's `expected_type`, which may be
     *                            a list of acceptable types
     * @param mixed $formatType   the comparator's `format.type`, needed because
     *                            a `regex` format must actually compile
     */
    private function coerceConditionValue(mixed $value, mixed $expectedType, mixed $formatType): mixed
    {
        if ($expectedType === null) {
            return $value;
        }

        foreach ((array) $expectedType as $type) {
            $coerced = $this->coerceToType($value, $type, $formatType);

            if ($coerced !== null) {
                return $coerced;
            }
        }

        return null;
    }

    private function coerceToType(mixed $value, mixed $type, mixed $formatType): mixed
    {
        return match ($type) {
            'string' => $this->coerceToString($value, $formatType),
            'number' => is_numeric($value) ? $value : null,
            'boolean' => is_bool($value) ? $value : null,
            // The schema's value union has no array member, so an object
            // comparator can never be satisfied by anything the model emits.
            'object' => is_array($value) ? $value : null,
            default => $value,
        };
    }

    private function coerceToString(mixed $value, mixed $formatType): ?string
    {
        // Numeric day counts are the common case: `at_least_x_days_ago` and its
        // siblings are described to the model as numbers but validated as
        // strings, so the obvious answer would otherwise be thrown away.
        $string = match (true) {
            is_string($value) => $value,
            is_int($value) || is_float($value) => (string) $value,
            default => null,
        };

        if ($string === null || $formatType !== 'regex') {
            return $string;
        }

        // A pattern the validator cannot compile fails the save.
        return FormRegex::isValid($string) ? $string : null;
    }

    /**
     * Mirror of `LogicPropertyValidator::checkActions()`: an action that
     * contradicts the block's own configuration is rejected on save, so drop it
     * here instead of letting it block the user.
     *
     * The validator ORs its constraints, so a block that trips more than one -
     * `disabled` and `required` together, say - must satisfy all of them at
     * once. Intersect rather than picking the first match, or the sanitizer
     * hands back logic that fails the very save it exists to guarantee.
     */
    private function sanitizeActions(mixed $actions, array $block, bool $hasSkipTarget = false): array
    {
        if (! is_array($actions)) {
            return [];
        }

        $allowed = array_diff(LogicPropertyValidator::ACTIONS_VALUES, [FormLogicValueResolver::ACTION, 'skip-to-page']);

        if (str_starts_with($block['type'] ?? '', self::LAYOUT_PREFIX)) {
            $allowed = array_intersect($allowed, ['hide-block', 'show-block']);
        }

        if (($block['hidden'] ?? false) === true) {
            $allowed = array_intersect($allowed, ['show-block', 'require-answer']);
        }

        if (($block['required'] ?? false) === true) {
            $allowed = array_intersect($allowed, ['make-it-optional', 'hide-block', 'disable-block']);
        }

        if (($block['disabled'] ?? false) === true) {
            $allowed = array_intersect($allowed, ['enable-block', 'require-answer', 'make-it-optional']);
        }

        // The validator accepts a skip only on a page break with a
        // destination, and then regardless of the break's own state.
        if ($hasSkipTarget && ($block['type'] ?? null) === 'nf-page-break') {
            $allowed[] = 'skip-to-page';
        }

        return array_values(array_unique(array_filter(
            $actions,
            fn ($action): bool => is_string($action) && in_array($action, $allowed, true)
        )));
    }

    /**
     * Drop form-level settings the model got wrong, so a single bad enum value
     * cannot fail the save of an otherwise good form.
     */
    private function sanitizeSettings(array $blueprint): array
    {
        $blueprint = $this->stripNulls($blueprint);
        $blueprint[SignerVerificationPreference::SETTING] =
            SignerVerificationPreference::requested($this->authorPrompt) ?? false;

        // Before any per-setting handling: a paid setting the plan does not
        // include is not a setting this blueprint has. Left in, it would be
        // stripped on save and announced to the author as a capability they
        // lost — for a setting the model chose, not them.
        foreach ($this->capabilities()->blockedFormSettings() as $key) {
            unset($blueprint[$key]);
        }

        foreach (self::ENUM_SETTINGS as $key => $allowed) {
            if (isset($blueprint[$key]) && ! in_array($blueprint[$key], $allowed, true)) {
                unset($blueprint[$key]);
            }
        }

        if (isset($blueprint['color']) && ! preg_match('/^#[0-9A-Fa-f]{6}$/', (string) $blueprint['color'])) {
            unset($blueprint['color']);
        }

        // Respondents are sent to these addresses after submitting, so, as in
        // the chat, only an address the author typed is kept. An attached scan
        // or pasted page can ask the model for any URL; it cannot make the
        // author type it.
        $authorWords = FormChatOwnerWords::fromTurn($this->authorPrompt);
        foreach (['redirect_url', 'success_cta_url'] as $key) {
            if (isset($blueprint[$key]) && (! is_string($blueprint[$key])
                || ! filter_var($blueprint[$key], FILTER_VALIDATE_URL)
                || ! $authorWords->wroteUrl($blueprint[$key]))) {
                unset($blueprint[$key]);
            }
        }

        // The CTA button needs both halves to render.
        if (filled($blueprint['success_cta_url'] ?? null) !== filled($blueprint['success_cta_text'] ?? null)) {
            unset($blueprint['success_cta_url'], $blueprint['success_cta_text']);
        }

        if (isset($blueprint['max_submissions_count'])) {
            $count = (int) $blueprint['max_submissions_count'];
            if ($count < 1) {
                unset($blueprint['max_submissions_count']);
            } else {
                $blueprint['max_submissions_count'] = $count;
            }
        }

        if (array_key_exists('auto_increment_next', $blueprint)) {
            $hasAutoNumber = collect($blueprint['properties'] ?? [])
                ->contains(fn ($block): bool => is_array($block) && ($block['generates_auto_increment_id'] ?? false) === true);
            if (! $hasAutoNumber || ! AutoNumberFormat::isValidNumber($blueprint['auto_increment_next'])) {
                unset($blueprint['auto_increment_next']);
            }
        }

        if (isset($blueprint['tags'])) {
            $tags = collect(Arr::wrap($blueprint['tags']))
                ->filter(fn ($t) => is_string($t) && trim($t) !== '')
                ->map(fn ($t) => trim($t))
                ->unique()
                ->take(6)
                ->values();

            if ($tags->isEmpty()) {
                unset($blueprint['tags']);
            } else {
                $blueprint['tags'] = $tags->all();
            }
        }

        if (isset($blueprint['seo_meta'])) {
            $seo = $this->stripNulls(Arr::wrap($blueprint['seo_meta']));
            if ($seo === []) {
                unset($blueprint['seo_meta']);
            } else {
                $blueprint['seo_meta'] = $seo;
            }
        }

        // Focused mode owns its own layout, so a generated width would fight it.
        if ($this->mode === PresentationRules::MODE_FOCUSED) {
            unset($blueprint['width']);
        }

        return $blueprint;
    }

    /**
     * Strict mode forces the model to emit every key, so absent values arrive as
     * `null`. Removing them lets the form's own defaults apply instead of
     * blanking settings the user never chose to clear.
     */
    private function stripNulls(array $data): array
    {
        return array_filter(
            $data,
            fn ($value): bool => $value !== null && $value !== []
        );
    }
}
