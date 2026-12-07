<?php

namespace App\Rules;

use App\Models\Forms\Form;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Observability\FailOpenReporter;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class CustomFieldValidationRule implements ValidationRule
{
    /**
     * Indicates whether the rule should be implicit.
     *
     * @var bool
     */
    public $implicit = true;

    private bool $errorOccurred = false;

    private ?string $attribute = null;

    /**
     * Create a new rule instance.
     *
     * @return void
     */
    public function __construct(
        public array $validation,
        public array $formData,
        public ?Form $form = null,
        public ?int $replacedSubmissionId = null,
    ) {
    }

    /**
     * Determine if the validation rule passes.
     *
     * @param string $attribute
     * @param mixed $value
     * @return bool
     */
    public function passes($attribute, $value)
    {
        $this->attribute = is_string($attribute) ? $attribute : null;

        $logicConditions = $this->validation['error_conditions']['conditions'] ?? null;
        if (empty($logicConditions) || empty($logicConditions['children'] ?? [])) {
            return true;
        }

        // Formy patch: the editor persists a condition row as soon as a field is
        // picked, before the author has chosen an operator or typed a value. A
        // rule nobody finished writing is not a rule — enforcing it rejected
        // every submission on a form whose author simply left a row half filled.
        if (!FormLogicConditionChecker::hasCompleteConditions($logicConditions)) {
            return true;
        }

        try {
            // Prepare form data with form context if form is provided
            $formDataWithContext = $this->formData;
            if ($this->form) {
                $formDataWithContext = array_merge($this->formData, [
                    'form' => [
                        'id' => $this->form->id,
                        'slug' => $this->form->slug,
                        'replaced_submission_id' => $this->replacedSubmissionId,
                    ]
                ]);
            }

            return FormLogicConditionChecker::conditionsMetWithForm(
                $logicConditions,
                $formDataWithContext,
                $this->form
            );
        } catch (\Throwable $e) {
            $this->errorOccurred = true;

            // Respondents only ever see the sanitised message, so without this
            // the real cause was lost entirely. The rule was authored in our
            // own builder, so a checker that cannot read it back is our bug,
            // and every submission it touches is being judged by a rule the
            // owner believes is running.
            FailOpenReporter::report(
                $e,
                'form.custom_validation',
                'A custom validation rule could not be evaluated; the field was rejected without its real rule running.',
                [
                    'form_id' => $this->form?->id,
                    'form_slug' => $this->form?->slug,
                    'property_id' => $this->attribute,
                    'property_name' => $this->fieldName(),
                ]
            );

            return false;
        }
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (!$this->passes($attribute, $value)) {
            $fail($this->message());
        }
    }

    /**
     * Get the validation error message.
     *
     * @return string
     */
    public function message()
    {
        if ($this->errorOccurred) {
            return trans('validation.custom_logic_error', ['field' => $this->fieldName()]);
        }
        return isset($this->validation['error_message']) ? $this->validation['error_message'] : trans('validation.invalid_input');
    }

    /**
     * Human-readable name of the field the rule is attached to, so the message
     * points at something the respondent can actually report.
     */
    private function fieldName(): string
    {
        foreach ($this->form?->properties ?? [] as $property) {
            if (($property['id'] ?? null) === $this->attribute && !empty($property['name'])) {
                return $property['name'];
            }
        }

        return trans('validation.property.unnamed_field');
    }
}
