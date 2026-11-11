<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

class EmailTemplateFactory extends Factory
{
    protected $model = EmailTemplate::class;

    public function definition(): array
    {
        $key = 'lifecycle.'.Str::slug($this->faker->unique()->words(2, true));

        return [
            'key' => $key,
            'name' => $this->faker->sentence(3),
            'category' => EmailMessage::CATEGORY_LIFECYCLE,
            'trigger_key' => 'user.registered',
            'body_format' => EmailTemplate::FORMAT_BLOCKS,
            'default_locale' => 'he',
            'status' => EmailTemplate::STATUS_DRAFT,
            'content' => [
                'he' => [
                    'subject' => 'שלום {{ user.first_name }}',
                    'preheader' => 'ברוכים הבאים',
                    'blocks' => [
                        ['type' => 'heading', 'text' => 'ברוך הבא, {{ user.first_name }}'],
                        ['type' => 'paragraph', 'text' => 'תודה שנרשמת ל{{ app.name }}.'],
                        ['type' => 'button', 'text' => 'התחלה', 'url' => '{{ app.url }}'],
                        ['type' => 'paragraph', 'text' => 'להסרה: {{ unsubscribe_url }}'],
                    ],
                ],
            ],
        ];
    }

    public function active(): static
    {
        return $this->state(fn () => ['status' => EmailTemplate::STATUS_ACTIVE]);
    }

    public function transactional(): static
    {
        return $this->state(fn () => [
            'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
            'trigger_key' => 'subscription.past_due',
        ]);
    }
}
