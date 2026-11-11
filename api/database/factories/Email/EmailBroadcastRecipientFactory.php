<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailBroadcastRecipient;
use Illuminate\Database\Eloquent\Factories\Factory;

class EmailBroadcastRecipientFactory extends Factory
{
    protected $model = EmailBroadcastRecipient::class;

    public function definition(): array
    {
        return [
            'email' => $this->faker->unique()->safeEmail(),
            'name' => $this->faker->name(),
            'status' => EmailBroadcastRecipient::STATUS_PENDING,
        ];
    }
}
