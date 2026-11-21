<?php

namespace App\Service\AI\Prompts\Form;

use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\Forms\FormLogicValueResolver;
use App\Service\AI\Prompts\Prompt;
use Illuminate\Support\Arr;

/**
 * Formy: second generation stage, adding conditional logic to an existing
 * blueprint.
 *
 * Logic is generated separately from the blueprint for two reasons. A condition
 * can only point at a block that actually survived sanitising, so it needs the
 * final field list rather than the model's first draft. And every field type
 * accepts a different set of operators, which as part of the blueprint schema
 * would mean a per-type condition schema for all 18 input types - far past what
 * strict structured outputs handles gracefully.
 *
 * The model answers with block refs; `FormBlueprintSanitizer` resolves those to
 * ids and drops any rule whose operator or action is not legal for its target.
 */
class GenerateFormLogicPrompt extends Prompt
{
    protected ?float $temperature = null;

    protected ?int $maxTokens = self::ANSWER_TOKENS + self::LOW_EFFORT_REASONING_TOKENS;

    protected ?string $reasoningEffort = 'low';

    /**
     * Answer budget for a form of a dozen questions, growing with the form up
     * to `MAX_ANSWER_TOKENS`. Room to think is added on top.
     */
    private const ANSWER_TOKENS = 4_000;

    private const MAX_ANSWER_TOKENS = 12_000;

    /**
     * How long the logic call may take, stated rather than derived from the
     * budget above.
     *
     * Logic runs last, on whatever time its job has left: after a long
     * document's reading budget in generation, and inside the reserve a chat
     * turn keeps after an import (`GenerateAiFormChat::IMPORT_RESERVE_SECONDS`).
     * Three minutes is room for a long form's rules and the thinking before
     * them at the authoring model's pace, and still fits both. The pass is
     * optional - generation carries on without it.
     */
    public const REQUEST_TIMEOUT_SECONDS = 180;

    public const PROMPT_TEMPLATE = <<<'EOD'
        Add conditional logic to the form below, so respondents only ever see the questions that
        are relevant to their previous answers.

        <form_description>
            {formPrompt}
        </form_description>

        <form_blocks>
            {blocksSummary}
        </form_blocks>

        Rules:
        - Only add a rule where it genuinely improves the form. A form with two well-chosen rules is
          better than one with ten contrived ones. Returning an empty list is a valid answer.
        - `ref` identifies the block the rule controls. `property_meta.id` holds the ref of the block
          being *tested*. Use only the refs listed above - never invent one.
        - A block can never test itself.
        - A block can only test a block that appears *before* it in the list. A respondent has not
          answered later questions yet.
        - Use only the operators listed for the tested block's type. Operators are per-type and using
          the wrong one silently disables the rule.
        - For presence operators (is_empty, is_not_empty, is_checked, is_not_checked) set value to true.
        - For select/multi_select, `value` must be one of that block's exact option labels.
        - Existing current_rules are authoritative. Modify only the conditions the owner requested,
          preserve unrelated conditions, and return one complete rule per affected target block.
        - Each conditional action sets the opposite static default automatically: show-block starts
          hidden, hide-block starts visible, require-answer starts optional, make-it-optional starts
          required, enable-block starts disabled, and disable-block starts enabled. Return only
          actions the owner requested; never return opposing actions for the same setting.
        - To show a required field only when the condition matches, use both show-block and
          require-answer. This keeps it hidden and optional otherwise.
        - When several answers should each trigger the same action on a block, return one rule for it
          whose conditions use operatorIdentifier "or".
        - Write date values as YYYY-MM-DD.

        Available actions: {actions}

        Operators by field type:
        {operatorReference}
    EOD;

    protected ?array $jsonSchema = null;

    /**
     * @param string $formPrompt   the original user description
     * @param array  $blocks       sanitized blocks, each with a `ref`, `type` and `name`
     */
    public function __construct(
        public string $formPrompt,
        protected array $blocks = []
    ) {
        parent::__construct();

        // A form transcribed from a long document can hold a hundred questions,
        // and a budget sized for a dozen runs out before its rules are written.
        $this->maxTokens = min(self::MAX_ANSWER_TOKENS, self::ANSWER_TOKENS + 40 * count($blocks))
            + self::LOW_EFFORT_REASONING_TOKENS;
    }

    protected function initialize(): void
    {
        parent::initialize();

        $this->completer->setMinimumRequestTimeout(self::REQUEST_TIMEOUT_SECONDS);
    }

    /**
     * Blocks the generator may attach a rule to, or test against. Layout blocks
     * can be shown and hidden but hold no answer to test.
     */
    public static function targetableBlocks(array $blocks): array
    {
        return array_values(array_filter(
            $blocks,
            fn (array $block): bool => filled($block['ref'] ?? null)
        ));
    }

    public static function testableBlocks(array $blocks): array
    {
        return array_values(array_filter(
            self::targetableBlocks($blocks),
            fn (array $block): bool => ! str_starts_with($block['type'] ?? '', 'nf-')
                && self::comparatorsFor($block['type'] ?? '') !== []
        ));
    }

    public static function buildSchema(array $blocks): array
    {
        $controllable = array_column(self::targetableBlocks($blocks), 'ref');
        $testable = array_column(self::testableBlocks($blocks), 'ref');

        // With nothing to test, any schema we build would be unsatisfiable.
        if ($testable === [] || $controllable === []) {
            return [];
        }

        return [
            'type' => 'object',
            'required' => ['rules'],
            'additionalProperties' => false,
            'properties' => [
                'rules' => [
                    'type' => 'array',
                    'description' => 'Conditional logic rules. Return an empty array when none apply.',
                    'items' => [
                        'type' => 'object',
                        'required' => ['ref', 'conditions', 'actions'],
                        'additionalProperties' => false,
                        'properties' => [
                            'ref' => [
                                'type' => 'string',
                                'enum' => $controllable,
                                'description' => 'Ref of the block this rule controls',
                            ],
                            'actions' => [
                                'type' => 'array',
                                'items' => [
                                    'type' => 'string',
                                    'enum' => self::generatedActions(),
                                ],
                                'description' => 'What happens when the conditions match',
                            ],
                            'conditions' => [
                                'type' => 'object',
                                'required' => ['operatorIdentifier', 'children'],
                                'additionalProperties' => false,
                                'properties' => [
                                    'operatorIdentifier' => [
                                        'type' => 'string',
                                        'enum' => ['and', 'or'],
                                        'description' => '"and" requires every condition, "or" any of them',
                                    ],
                                    'children' => [
                                        'type' => 'array',
                                        'items' => [
                                            'type' => 'object',
                                            'required' => ['value'],
                                            'additionalProperties' => false,
                                            'properties' => [
                                                'value' => [
                                                    'type' => 'object',
                                                    'required' => ['property_meta', 'operator', 'value'],
                                                    'additionalProperties' => false,
                                                    'properties' => [
                                                        'property_meta' => [
                                                            'type' => 'object',
                                                            'required' => ['id', 'type'],
                                                            'additionalProperties' => false,
                                                            'properties' => [
                                                                'id' => [
                                                                    'type' => 'string',
                                                                    'enum' => $testable,
                                                                    'description' => 'Ref of the block being tested',
                                                                ],
                                                                'type' => [
                                                                    'type' => 'string',
                                                                    'description' => 'That block\'s field type',
                                                                ],
                                                            ],
                                                        ],
                                                        'operator' => [
                                                            'type' => 'string',
                                                            'enum' => self::knownOperators(),
                                                            'description' => 'Must be valid for the tested block\'s type',
                                                        ],
                                                        'value' => [
                                                            'type' => ['string', 'number', 'boolean', 'null'],
                                                            'description' => 'Comparison value, or true for presence checks',
                                                        ],
                                                    ],
                                                ],
                                            ],
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }

    public static function comparatorsFor(string $type): array
    {
        return self::usableComparators(
            Arr::get(FormBlueprintSanitizer::conditionMapping(), $type . '.comparators', []) ?? []
        );
    }

    /**
     * Comparators expecting an object want a value shape - a date range, a
     * matrix cell map - that the schema's `string|number|boolean|null` value
     * union cannot express. Offering them only invites answers the validator
     * will reject, so leave them out of both the prompt and the schema enum.
     */
    private static function usableComparators(array $comparators): array
    {
        return array_keys(array_filter(
            $comparators,
            fn ($definition): bool => ($definition['expected_type'] ?? null) !== 'object'
                && empty($definition['custom_validation_only'])
        ));
    }

    /**
     * Actions a generated rule may take. Writing a value and skipping to a
     * page both need configuration this stage cannot supply (a value source,
     * a destination page), so the save would reject them.
     *
     * @return list<string>
     */
    public static function generatedActions(): array
    {
        return array_values(array_diff(
            LogicPropertyValidator::ACTIONS_VALUES,
            [FormLogicValueResolver::ACTION, 'skip-to-page'],
        ));
    }

    /**
     * Union of every operator, used as the schema enum. Per-type correctness is
     * enforced by the prompt and then by the sanitizer, because a strict schema
     * cannot express "operator depends on the sibling `type` value".
     */
    private static function knownOperators(): array
    {
        $operators = [];
        foreach (FormBlueprintSanitizer::conditionMapping() as $definition) {
            foreach (self::usableComparators($definition['comparators'] ?? []) as $operator) {
                $operators[$operator] = true;
            }
        }

        return array_keys($operators);
    }

    /**
     * Skip the round-trip entirely when the form has nothing to branch on.
     */
    public static function isApplicableTo(array $blocks): bool
    {
        return self::buildSchema($blocks) !== [] && count(self::testableBlocks($blocks)) > 1;
    }

    public function isApplicable(): bool
    {
        return self::isApplicableTo($this->blocks);
    }

    public function execute(): mixed
    {
        if (! $this->isApplicable()) {
            return ['rules' => []];
        }

        $this->jsonSchema = self::buildSchema($this->blocks);

        $result = parent::execute();

        return is_array($result) ? $result : ['rules' => []];
    }

    protected function getSystemMessage(): ?string
    {
        return 'You are an AI assistant that adds conditional logic to forms. Conditional logic hides irrelevant questions'
            . ' so each respondent answers only what applies to them. Be conservative: add a rule only when the form description'
            . ' or the field list clearly implies branching, and never invent a rule just to use the feature.'
            . ' Return structural values (refs, operators, actions) exactly as given - they are identifiers, not prose, and must not be translated.';
    }

    protected function getPromptTemplate(): string
    {
        return self::PROMPT_TEMPLATE;
    }

    protected function getPromptVariables(): array
    {
        $vars = parent::getPromptVariables();
        $vars['{blocksSummary}'] = self::describeBlocks($this->blocks);
        $vars['{operatorReference}'] = self::describeOperators($this->blocks);
        $vars['{actions}'] = implode(', ', self::generatedActions());

        return $vars;
    }

    /**
     * Give the model the ref, type, current state and options of each block, so
     * it can pick both a legal operator and a real option value.
     */
    public static function describeBlocks(array $blocks): string
    {
        $lines = [];

        foreach (self::targetableBlocks($blocks) as $index => $block) {
            $type = $block['type'] ?? 'text';
            $parts = [
                sprintf('%d. ref: %s', $index + 1, $block['ref']),
                'type: ' . $type,
                'label: ' . ($block['name'] ?? ''),
            ];

            if (($block['required'] ?? false) === true) {
                $parts[] = 'required';
            }
            if (($block['hidden'] ?? false) === true) {
                $parts[] = 'hidden';
            }
            if (($block['disabled'] ?? false) === true) {
                $parts[] = 'disabled';
            }
            if (! empty($block['logic'])) {
                $parts[] = 'current_rules: ' . json_encode($block['logic'], JSON_UNESCAPED_UNICODE);
            }

            $options = array_column($block[$type]['options'] ?? [], 'name');
            if ($options !== []) {
                $parts[] = 'options: ' . implode(' | ', $options);
            }

            $lines[] = implode(', ', $parts);
        }

        return implode("\n", $lines);
    }

    public static function describeOperators(array $blocks): string
    {
        $types = array_unique(array_column(self::testableBlocks($blocks), 'type'));
        sort($types);

        return implode("\n", array_map(
            fn (string $type): string => '- ' . $type . ': ' . implode(', ', self::comparatorsFor($type)),
            $types
        ));
    }
}
