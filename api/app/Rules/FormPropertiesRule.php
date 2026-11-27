<?php

namespace App\Rules;

use App\Models\Workspace;
use App\Rules\PropertyValidators\CorePropertyValidator;
use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Rules\PropertyValidators\PaymentPropertyValidator;
use App\Rules\PropertyValidators\PropertyValidatorInterface;
use App\Rules\PropertyValidators\RememberOnDevicePropertyValidator;
use App\Rules\PropertyValidators\RepeaterPropertyValidator;
use App\Rules\PropertyValidators\SelectOptionsPropertyValidator;
use App\Rules\PropertyValidators\TypePropertyValidator;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Contracts\Validation\ValidatorAwareRule;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Validator;

/**
 * Single-pass validation rule for form properties.
 * Replaces Laravel's wildcard validation (properties.*) with a more efficient
 * single loop that validates all properties at once.
 *
 * This dramatically improves performance for forms with many properties
 * by avoiding Laravel's validation framework overhead per property.
 */
class FormPropertiesRule implements ValidationRule, ValidatorAwareRule
{
    /**
     * @var PropertyValidatorInterface[]
     */
    private array $validators = [];

    private ?Workspace $workspace;

    private ?Validator $validator = null;

    /**
     * @param  bool  $enforceFieldLimit  False for a draft: a form over the
     *   plan's question cap is saved as it stands and only kept from going
     *   public. Refusing the save lost the author's work at the first save,
     *   most often an AI or template form they had not yet seen working.
     */
    /**
     * @param  array|null  $storedProperties  The form's properties as saved, when
     *   it is saved already: a payment block is checked in full only when it is
     *   added or moved to another connection (CardcomPaymentBlockValidator).
     */
    public function __construct(
        ?Workspace $workspace = null,
        private readonly bool $enforceFieldLimit = true,
        private readonly ?array $storedProperties = null,
    ) {
        $this->workspace = $workspace;

        // Register validators in order of execution
        $this->validators = [
            new CorePropertyValidator(),
            new RememberOnDevicePropertyValidator(),
            new TypePropertyValidator(),
            new PaymentPropertyValidator($workspace),
            new LogicPropertyValidator(),
            new SelectOptionsPropertyValidator(),
            new RepeaterPropertyValidator(),
        ];
    }

    /**
     * Set the current validator.
     */
    public function setValidator(Validator $validator): static
    {
        $this->validator = $validator;
        return $this;
    }

    /**
     * Run the validation rule.
     *
     * @param  \Closure(string): \Illuminate\Translation\PotentiallyTranslatedString  $fail
     */
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (!is_array($value)) {
            $fail(trans('validation.form_properties.invalid'));
            return;
        }

        // Plan-tier field-count gate. Free workspaces are capped per
        // `config/plans.php` (`fields_per_form`); structural / page-break
        // helper blocks (`nf-*`) are not counted toward the user-facing
        // limit so multi-page forms remain composable on Free. Throwing a
        // structured PlanLimitException short-circuits validation and lets
        // the editor open the scenario upgrade modal directly rather than
        // surfacing the failure as an inline 422 the user might dismiss.
        if ($this->workspace && $this->enforceFieldLimit) {
            \App\Service\Plans\PlanPolicy::assertFieldCount($this->workspace, $value);
        }

        $allErrors = [];

        // Submission answers are stored keyed by property id, so two fields
        // sharing an id means the second silently overwrites the first and the
        // owner loses answers with nothing to show for it. The editor mints
        // UUIDs and never collides, but AI-generated definitions, template
        // imports and direct API writes all can -- and the failure is invisible
        // until someone notices a column is missing.
        $seen = [];
        foreach ($value as $index => $property) {
            $id = is_array($property) ? ($property['id'] ?? null) : null;
            if (!is_string($id) || $id === '') {
                continue;
            }

            if (isset($seen[$id])) {
                $allErrors["properties.{$index}.id"] = [
                    trans('validation.form_properties.duplicate_id', [
                        'name' => $property['name'] ?? trans('validation.property.unnamed_field'),
                    ]),
                ];
                continue;
            }

            $seen[$id] = $index;
        }

        $context = [
            'properties' => $value,
            'workspace' => $this->workspace,
            'stored_properties' => $this->storedProperties ?? [],
            'user' => Auth::user(),
        ];

        // Single pass through all properties
        foreach ($value as $index => $property) {
            if (!is_array($property)) {
                $allErrors["properties.{$index}"] = [trans('validation.form_properties.invalid')];
                continue;
            }

            // Run each validator on this property
            foreach ($this->validators as $validator) {
                $propertyErrors = $validator->validate($property, $index, $context);

                // Collect errors with proper attribute keys
                foreach ($propertyErrors as $field => $message) {
                    $errorKey = "properties.{$index}.{$field}";
                    if (!isset($allErrors[$errorKey])) {
                        $allErrors[$errorKey] = [];
                    }
                    $allErrors[$errorKey][] = $message;
                }
            }
        }

        // Add errors directly to the validator's message bag
        // This ensures proper error format matching Laravel's wildcard validation
        if ($this->validator && !empty($allErrors)) {
            foreach ($allErrors as $errorKey => $messages) {
                foreach ($messages as $message) {
                    $this->validator->errors()->add($errorKey, $message);
                }
            }
            // Trigger a generic fail to mark validation as failed
            // The actual errors are already in the message bag
            $fail(trans('validation.form_properties.invalid'));
        }
    }
}
