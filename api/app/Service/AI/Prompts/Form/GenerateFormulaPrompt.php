<?php

namespace App\Service\AI\Prompts\Form;

use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\Prompts\Prompt;
use App\Service\Forms\Computed\FormulaValidator;

/**
 * Turns a Hebrew description ("סך הכול לתשלום כולל מע\"מ") into a Formy
 * computed-field formula.
 *
 * This is deliberately *not* a port of upstream's formula generator. Upstream
 * targets its `computed_variables` subsystem and a formula language with
 * conditionals and text functions; Formy models computed fields as ordinary
 * `properties` entries evaluated by {@see \App\Service\Forms\Computed\ComputedFieldResolver},
 * whose grammar is `{field-id}` references, the four arithmetic operators,
 * parentheses, numeric literals and numeric/date functions (ABS, CEIL, FLOOR,
 * ROUND, MIN, MAX, MONTH, YEAR, DAY). Emitting upstream's syntax here would produce formulas that
 * never resolve.
 *
 * The hard part is not the arithmetic, it is the mapping: authors describe the
 * formula in Hebrew using field *names*, while the engine only understands
 * field *ids* (UUIDs). Making the model do that mapping — with the id list in
 * front of it — is the whole value of the feature, since writing a UUID formula
 * by hand is what makes the manual editor painful.
 */
class GenerateFormulaPrompt extends Prompt
{
    protected ?float $temperature = null;

    /**
     * A formula is one line, but the mapping from Hebrew field names to ids is
     * the whole job, so the budget is mostly room to think.
     */
    protected ?int $maxTokens = 2_000 + self::LOW_EFFORT_REASONING_TOKENS;

    protected ?string $reasoningEffort = 'low';

    public const PROMPT_TEMPLATE = <<<'EOD'
        Write a computed-field formula for a Formy form, based on the author's description.

        <author_description>
        {formulaPrompt}
        </author_description>

        <form_title>
        {formTitle}
        </form_title>

        <available_fields>
        {availableFields}
        </available_fields>

        <existing_formula>
        {existingFormula}
        </existing_formula>

        FORMULA GRAMMAR — this is the complete grammar. Nothing else exists:
        - Field reference: {field_id} using an id from <available_fields>, wrapped in curly braces.
        - Numeric literals: 12, 0.17, .5
        - Operators: + - * / and unary minus
        - Parentheses for grouping
        - Functions, case-insensitive, written with brackets and comma-separated arguments:
          ABS(x), CEIL(x), FLOOR(x) — exactly one argument each
          ROUND(x) or ROUND(x, decimals) — decimals must be a whole number 0-10
          MIN(a, b, ...) and MAX(a, b, ...) — one or more arguments
          MONTH(date), YEAR(date), DAY(date) — the entered calendar month (1-12),
          year or day (1-31), from a date field, not an hours-only field.

        There are NO other functions (no SUM, IF, CONCAT, LEN, UPPER, LOWER, AVG),
        NO comparisons, NO conditionals, NO text concatenation, NO percent sign,
        and NO named variables. Use `+` to add values, not SUM. If the description
        cannot be expressed with the grammar above, return success = false and
        explain why in Hebrew — do not approximate with invented syntax.

        RULES:
        - Only reference ids that appear in <available_fields>. Never invent an id, never
          reference a field by its name, and never reference the field being defined.
        - Reference numeric fields in arithmetic. Use MONTH({date_id}), YEAR({date_id})
          or DAY({date_id}) to extract a calendar part from a date field; blank or invalid
          dates produce no result. Do not infer dates from text or hours-only fields.
        - Express percentages as multiplication by a decimal: 17% VAT is `* 1.17`, a 10%
          discount is `* 0.9`.
        - Keep the formula as short as the description allows. Do not add rounding,
          clamping or defaults that the author did not ask for — the grammar cannot express
          them anyway.
        - If <existing_formula> is not empty, treat the description as an edit request against
          it and preserve the parts the author did not ask to change.
        - `name` is a short Hebrew label for the computed field (2-4 words), suitable as the
          field's name in the form. If <existing_formula> is not empty, return the same
          intent as before unless the description changes what is computed.
        - `explanation` is one short Hebrew sentence describing what the formula computes,
          written for a form author who is not a programmer. Refer to fields by their Hebrew
          names, never by id.
    EOD;

    protected ?array $jsonSchema = [
        'type' => 'object',
        'required' => ['success', 'formula', 'name', 'explanation'],
        'additionalProperties' => false,
        'properties' => [
            'success' => [
                'type' => 'boolean',
                'description' => 'False when the description cannot be expressed with the supported grammar.',
            ],
            'formula' => [
                'type' => 'string',
                'description' => 'The formula, or an empty string when success is false.',
            ],
            'name' => [
                'type' => 'string',
                'description' => 'Short Hebrew label for the computed field. Empty string when success is false.',
            ],
            'explanation' => [
                'type' => 'string',
                'description' => 'One Hebrew sentence: what the formula computes, or why it cannot be written.',
            ],
        ],
    ];

    public function __construct(
        public string $formulaPrompt,
        public string $formTitle = '',
        public array $availableFields = [],
        public string $existingFormula = '',
        public ?string $selfFieldId = null,
    ) {
        parent::__construct();
    }

    protected function getSystemMessage(): ?string
    {
        return 'You are an AI assistant that writes arithmetic formulas for Formy computed form fields.'
            . ' You emit only the restricted grammar described in the prompt: field references in curly braces, numeric literals, + - * /, parentheses, and ABS, CEIL, FLOOR, ROUND, MIN, MAX, MONTH, YEAR, or DAY calls.'
            . ' Formy is a Hebrew-only product. The `name` and `explanation` you return are shown to the form author, so write them in natural modern Hebrew.'
            . ' Field ids inside the formula are opaque identifiers and must be copied verbatim; never translate, shorten or reformat them.'
            . ' Prefer refusing (success = false, with a Hebrew explanation) over returning a formula that is only approximately what the author asked for. A wrong formula silently produces wrong numbers for every respondent.';
    }

    protected function getPromptTemplate(): string
    {
        return self::PROMPT_TEMPLATE;
    }

    protected function getPromptVariables(): array
    {
        $variables = parent::getPromptVariables();

        $variables['{availableFields}'] = $this->formatAvailableFields();
        $variables['{existingFormula}'] = trim($this->existingFormula) === ''
            ? 'None — this is a new formula.'
            : $this->existingFormula;

        return $variables;
    }

    public function execute(): array
    {
        return $this->processOutput(parent::execute());
    }

    /**
     * Validate before the result ever reaches the editor.
     *
     * A model that returns `SUM({a},{b})` or a reference to a deleted field
     * produces a computed field that resolves to null for every respondent, and
     * the author has no way to tell why. Failing loudly here turns that into a
     * Hebrew "could not write this formula" message.
     */
    private function processOutput(array $result): array
    {
        $success = (bool) ($result['success'] ?? false);
        $formula = trim((string) ($result['formula'] ?? ''));
        $name = trim((string) ($result['name'] ?? ''));
        $explanation = trim((string) ($result['explanation'] ?? ''));

        if (!$success || $formula === '') {
            return [
                'success' => false,
                'formula' => '',
                'name' => '',
                'explanation' => $explanation !== '' ? $explanation : trans('messages.ai_formula.not_expressible'),
                'references' => [],
            ];
        }

        $validation = (new FormulaValidator())->validate(
            $formula,
            $this->allowedReferenceIds(),
            $this->selfFieldId,
        );

        if (!$validation['valid']) {
            return [
                'success' => false,
                'formula' => '',
                'name' => '',
                'explanation' => trans('messages.ai_formula.invalid_' . $validation['error']),
                'references' => [],
            ];
        }

        // Only the author-facing strings are language-checked. The formula
        // itself is UUIDs and operators, which the guard would reject as
        // "not Hebrew".
        HebrewUserCopyGuard::assertSpeaksHebrew([
            'name' => $name,
            'description' => $explanation,
        ]);

        return [
            'success' => true,
            'formula' => $formula,
            'name' => $name,
            'explanation' => $explanation,
            'references' => $validation['references'],
        ];
    }

    /**
     * @return array<int, string>
     */
    private function allowedReferenceIds(): array
    {
        return collect($this->availableFields)
            ->pluck('id')
            ->filter(fn ($id) => is_string($id) && $id !== '')
            ->values()
            ->all();
    }

    private function formatAvailableFields(): string
    {
        $lines = collect($this->availableFields)
            ->filter(fn ($field) => is_array($field) && !empty($field['id']))
            ->map(function (array $field) {
                $name = trim((string) ($field['name'] ?? ''));
                $type = (string) ($field['type'] ?? 'unknown');

                return sprintf(
                    '- id: %s | name: %s | type: %s',
                    $field['id'],
                    $name === '' ? '(untitled)' : $name,
                    $type,
                );
            })
            ->all();

        if (empty($lines)) {
            return 'No fields are available. Any formula referencing a field is impossible.';
        }

        return implode("\n", $lines);
    }
}
