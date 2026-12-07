<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationStep;
use Illuminate\Database\Eloquent\Factories\Factory;

class EmailAutomationStepFactory extends Factory
{
    protected $model = EmailAutomationStep::class;

    public function definition(): array
    {
        return [
            'email_automation_id' => EmailAutomation::factory(),
            'position' => 1,
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => null,
            'wait_minutes' => null,
            'conditions' => null,
        ];
    }

    public function wait(int $minutes): static
    {
        return $this->state(fn () => [
            'type' => EmailAutomationStep::TYPE_WAIT,
            'wait_minutes' => $minutes,
            'template_key' => null,
        ]);
    }

    public function send(string $templateKey, ?array $conditions = null): static
    {
        return $this->state(fn () => [
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => $templateKey,
            'conditions' => $conditions,
        ]);
    }

    public function condition(array $conditions): static
    {
        return $this->state(fn () => [
            'type' => EmailAutomationStep::TYPE_CONDITION,
            'conditions' => $conditions,
            'template_key' => null,
        ]);
    }
}
