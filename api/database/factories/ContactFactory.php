<?php

namespace Database\Factories;

use App\Models\Contact;
use Illuminate\Database\Eloquent\Factories\Factory;

class ContactFactory extends Factory
{
    protected $model = Contact::class;

    public function definition(): array
    {
        return [
            'email' => $this->faker->unique()->safeEmail(),
            'name' => $this->faker->name(),
            'company' => $this->faker->company(),
            'locale' => 'he',
        ];
    }

    public function withPhone(string $phone = '0522345678'): self
    {
        return $this->state(fn () => ['phone' => $phone]);
    }
}
