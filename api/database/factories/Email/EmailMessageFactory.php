<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailMessage;
use Illuminate\Database\Eloquent\Factories\Factory;

class EmailMessageFactory extends Factory
{
    protected $model = EmailMessage::class;

    public function definition(): array
    {
        return [
            'template_key' => 'system.welcome',
            'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
            'status' => EmailMessage::STATUS_SENT,
            'to_email' => $this->faker->unique()->safeEmail(),
            'to_name' => $this->faker->name(),
            'subject' => $this->faker->sentence(),
            'provider' => 'ses',
            'locale' => 'he',
            'sent_at' => now(),
        ];
    }

    public function delivered(): static
    {
        return $this->state(fn () => [
            'status' => EmailMessage::STATUS_DELIVERED,
            'delivered_at' => now(),
        ]);
    }

    public function bounced(): static
    {
        return $this->state(fn () => [
            'status' => EmailMessage::STATUS_BOUNCED,
            'bounced_at' => now(),
            'error' => 'Permanent/General',
        ]);
    }

    public function suppressed(): static
    {
        return $this->state(fn () => [
            'status' => EmailMessage::STATUS_SUPPRESSED,
            'suppression_reason' => 'unsubscribed',
            'sent_at' => null,
        ]);
    }
}
