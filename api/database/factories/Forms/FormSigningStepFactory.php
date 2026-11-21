<?php

namespace Database\Factories\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use Illuminate\Database\Eloquent\Factories\Factory;

class FormSigningStepFactory extends Factory
{
    protected $model = FormSigningStep::class;

    public function definition(): array
    {
        return [
            'routing_order' => 1,
            'action' => FormSigningStep::ACTION_SIGN,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
            'assigned_email' => $this->faker->unique()->safeEmail(),
            'assigned_name' => $this->faker->name(),
            'can_request_changes' => true,
            'require_identity_verification' => false,
        ];
    }

    public function forForm(Form $form): self
    {
        return $this->state(fn () => ['form_id' => $form->id]);
    }

    public function atOrder(int $order): self
    {
        return $this->state(fn () => ['routing_order' => $order]);
    }

    public function approving(): self
    {
        return $this->state(fn () => ['action' => FormSigningStep::ACTION_APPROVE]);
    }

    public function cc(): self
    {
        return $this->state(fn () => ['action' => FormSigningStep::ACTION_CC]);
    }

    /**
     * Recipient read from an answer on the submission rather than configured
     * once on the form.
     */
    public function fromField(string $fieldId): self
    {
        return $this->state(fn () => [
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
            'assigned_field_id' => $fieldId,
            'assigned_email' => null,
        ]);
    }

    /**
     * Skipped when the field that addresses it is left blank. Only meaningful
     * together with `fromField()`.
     */
    public function optional(): self
    {
        return $this->state(fn () => ['is_optional' => true]);
    }
}
