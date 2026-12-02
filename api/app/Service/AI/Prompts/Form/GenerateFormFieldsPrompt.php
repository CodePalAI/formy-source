<?php

namespace App\Service\AI\Prompts\Form;

use App\Service\AI\AiRichText;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\Prompts\Prompt;
use App\Service\Forms\AgentFormAuthoringGuide;

class GenerateFormFieldsPrompt extends Prompt
{
    protected ?float $temperature = null;

    /**
     * New fields' JSON, plus room to think. A request for a long list - a
     * questionnaire's worth of questions added to a form - ran out at the
     * 4,000 this was, and the author was told the whole request had failed
     * (finish_reason=length at 8,000 with the reasoning, 20.10). The wait it
     * implies, 270 seconds, still fits inside the job's.
     */
    protected ?int $maxTokens = 8_000 + self::LOW_EFFORT_REASONING_TOKENS;

    protected ?string $reasoningEffort = 'low';

    /**
     * The prompt template for generating forms
     */
    public const PROMPT_TEMPLATE = <<<'EOD'
        Generate form field(s) based on the description below.

        <field_description>
            {formPrompt}
        </field_description>

        <current_form_context>
        Form Title: {formTitle}
        Existing Fields: {existingFields}
        </current_form_context>
        
        Return an array of field objects that fit the context and complement the existing form structure. Consider the form's purpose and existing fields when generating new fields.

        Presentation mode and constraints:
        {modeConstraints}

        Available field types (mode-aware):
        {allowedFieldTypesList}
        
        HTML formatting for nf-text:
        - Headers: <h1>, <h2> for section titles and subtitles
        - Text formatting: <b> or <strong> for bold, <i> or <em> for italic, <u> for underline, <s> for strikethrough
        - Links: <a href="url">link text</a> for hyperlinks
        - Lists: <ul><li>item</li></ul> for bullet lists, <ol><li>item</li></ol> for numbered lists
        - Colors: <span style="color: #hexcode">colored text</span> for colored text
        - Paragraphs: <p>paragraph text</p> for text blocks with spacing
        Use these HTML tags to create well-structured and visually appealing form content.
        {richTextGuidance}
        
        {widthGuidance}
        
        Follow this shared respondent-experience baseline:
        {authoringGuidelines}

        Additional field-specific guidance:
        - For number fields, consider if rating, scale, or slider would be more appropriate
        - For rich text fields, consider if multi-line, matrix, or barcode input would be useful
        
        Return an array of field objects that:
        - Match the field description requirements
        - Complement the existing form structure
        - Use appropriate field types and configurations
        - Include proper validation and help text (leave empty if not needed)
        - Follow the form's overall purpose and flow
    EOD;

    /**
     * JSON schema for form output.
     *
     * Built per-instance rather than declared inline because the set of legal
     * block types depends on the form's presentation mode, which only arrives
     * with the constructor params.
     */
    protected ?array $jsonSchema = null;

    public function __construct(
        public string $formPrompt,
        public string $formTitle = '',
        public array $existingFields = [],
        public array $params = []
    ) {
        parent::__construct();

        $this->jsonSchema = self::buildJsonSchema(self::allowedFieldTypes($this->params));
    }

    /**
     * The advertised types and the schema's accepted types are derived from the
     * same source, so the prompt can never again offer a block the schema
     * rejects - previously matrix, rating, scale, slider, signature and barcode
     * were described here but absent from the anyOf.
     */
    /**
     * Formy: computed fields are offered here too.
     *
     * They were excluded while this prompt saw the form as prose only — a
     * formula it wrote could reference nothing and would render blank forever.
     * The editor now sends each existing block's id, and the same ref map the
     * form chat uses is built from them, so a formula written here resolves
     * against real blocks like any other.
     */
    public static function allowedFieldTypes(array $params): array
    {
        return PresentationRules::buildContext($params)['allowedFieldTypes'];
    }

    public static function buildJsonSchema(?array $allowedFieldTypes = null): array
    {
        return [
            'type' => 'object',
            'required' => ['properties'],
            'additionalProperties' => false,
            'properties' => [
                'properties' => [
                    'type' => 'array',
                    'description' => 'Array of form fields and elements',
                    'items' => [
                        'anyOf' => FormFieldSchemas::propertyAnyOf($allowedFieldTypes),
                    ],
                ],
            ],
            'definitions' => FormFieldSchemas::definitionsFor($allowedFieldTypes),
        ];
    }

    protected function getSystemMessage(): ?string
    {
        return 'You are an AI assistant specialized in generating form fields. Create appropriate field objects that fit the context and complement existing form structures. Focus on choosing the right field types and configurations based on the data being collected.'
            . ' Formy is a Hebrew-only product. Write every generated user-facing string in natural modern Hebrew, regardless of the language of the existing form or field description. Proper names, brand names, acronyms, URLs, and email examples may remain in their native form inside otherwise Hebrew copy.'
            . ' Keep field labels, help text, placeholders, and option labels in Hebrew. Do not translate structural keys, type or enum values, or HTML tag names.'
            . ' PAYMENT SAFETY: a real payment field is intentionally unavailable to AI because the form owner must connect and select their own Stripe account. Never claim through copy or controls that a card will be charged, recurring billing is active, Stripe processes the form, card details are secured, or a payment receipt will be sent.';
    }

    protected function getPromptTemplate(): string
    {
        return self::PROMPT_TEMPLATE;
    }

    /**
     * Override the execute method to automatically process the output
     */
    public function execute(): array
    {
        $formData = parent::execute();
        return $this->processOutput($formData);
    }

    /**
     * Override getPromptVariables to handle complex formatting
     */
    protected function getPromptVariables(): array
    {
        $variables = parent::getPromptVariables();

        // Add the formatted existing fields
        $variables['{existingFields}'] = $this->formatExistingFields();

        $rules = PresentationRules::buildContext($this->params);
        $variables['{modeConstraints}'] = $rules['constraintsText'];
        $variables['{widthGuidance}'] = $rules['mode'] === PresentationRules::MODE_FOCUSED
            ? 'In focused mode, do not use width options. Each step contains a single full-width question.'
            : 'Field width options:\n- width: "full" (default)\n- width: "1/2"\n- width: "1/3"\n- width: "2/3"\n- width: "1/4"\n- width: "3/4"\nFields can share rows when room allows.';
        $variables['{allowedFieldTypesList}'] = FormFieldSchemas::describeTypes(self::allowedFieldTypes($this->params));
        $variables['{authoringGuidelines}'] = AgentFormAuthoringGuide::fieldsPrompt();
        $variables['{richTextGuidance}'] = AiRichText::PROMPT_GUIDANCE;

        return $variables;
    }

    /**
     * Format existing fields for display in the prompt.
     *
     * Each block is named by the same short ref the form chat uses, so a
     * `computed` formula can point at one: `{b2} * {b3}`. Blocks without an id
     * (an older editor, or a block still being created) simply get no ref and
     * cannot be referenced, which is the safe direction.
     */
    private function formatExistingFields(): string
    {
        if (empty($this->existingFields)) {
            return 'No existing fields';
        }

        $formatted = [];
        foreach (FormChatEditor::mapRefs($this->existingFields) as $ref => $field) {
            $formatted[] = sprintf(
                '- %s (%s) [ref: %s]',
                $field['name'] ?? 'Unnamed field',
                $field['type'] ?? 'Unknown type',
                $ref
            );
        }

        // Blocks the ref map skipped still belong in the listing: the model has
        // to know they exist so it does not propose a duplicate.
        foreach ($this->existingFields as $field) {
            if (! is_array($field) || filled($field['id'] ?? null)) {
                continue;
            }
            $formatted[] = sprintf(
                '- %s (%s)',
                $field['name'] ?? 'Unnamed field',
                $field['type'] ?? 'Unknown type'
            );
        }

        return $formatted === [] ? 'No existing fields' : implode("\n", $formatted);
    }

    /**
     * Process the AI output to ensure it meets our requirements
     */
    public function processOutput(array $formFields): array
    {
        $properties = $formFields['properties'] ?? [];

        // Sanitized through the same pipeline the form chat uses, seeded with
        // the blocks already in the form, so a `computed` formula written here
        // resolves against their real ids instead of a ref that means nothing
        // once the field lands in the editor.
        $sanitizer = FormBlueprintSanitizer::make($this->params);
        $sanitizer->seedExistingBlocks(FormChatEditor::mapRefs($this->existingFields));
        $generated = $sanitizer->sanitizeIncomingBlocks($properties);
        $generatedIds = array_flip(array_column($generated, 'id'));

        // Payment claims are judged against the whole form: a form that really
        // does charge is entitled to say so, and the newly generated blocks on
        // their own would never show that.
        $survivors = UnsupportedPaymentClaimSanitizer::sanitizeFields(
            array_merge(array_values(array_filter($this->existingFields, 'is_array')), $generated)
        );

        // Only the newly generated blocks are returned; the existing ones were
        // passed in for context and are already in the editor.
        $processedFields = array_values(array_filter(
            $survivors,
            static fn ($field) => is_array($field) && isset($generatedIds[$field['id'] ?? ''])
        ));

        // Untranslated copy the product has a Hebrew default for is dropped
        // rather than thrown on; the job reports what went.
        $processedFields = HebrewUserCopyGuard::repair(
            ['properties' => $processedFields],
            $this->droppedCopy
        )['properties'] ?? [];
        $this->untranslatedCopy = HebrewUserCopyGuard::untranslatedSubstantiveCopy(
            ['properties' => $processedFields]
        );
        HebrewUserCopyGuard::assertSpeaksHebrew(['properties' => $processedFields]);

        // Optimize fields for focused mode
        $mode = $this->params['presentation_style'] ?? PresentationRules::MODE_CLASSIC;
        $optimizedFormData = FocusedFormOptimizer::optimizeFormProperties(
            ['properties' => $processedFields],
            $mode
        );

        return $optimizedFormData['properties'];
    }
}
