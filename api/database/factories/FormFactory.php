<?php

namespace Database\Factories;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

class FormFactory extends Factory
{
    protected $model = Form::class;

    public function forWorkspace(Workspace $workspace)
    {
        return $this->state(function (array $attributes) use ($workspace) {
            return [
                'workspace_id' => $workspace->id,
            ];
        });
    }

    public function withProperties(array $properties)
    {
        return $this->state(function (array $attributes) use ($properties) {
            return [
                'properties' => $properties,
            ];
        });
    }

    public function createdBy(User $user)
    {
        return $this->state(function (array $attributes) use ($user) {
            return [
                'creator_id' => $user->id,
            ];
        });
    }

    /**
     * Define the model's default state.
     *
     * @return array
     */
    public function definition()
    {
        return [
            'title' => $this->faker->text(30),
            'description' => $this->faker->randomHtml(1),
            'visibility' => 'public',
            // Formy: Hebrew-only product mode. New forms default to Hebrew text
            // direction so factories used in tests/seeders match production
            // behavior.
            'language' => 'he',
            'layout_rtl' => true,
            'theme' => $this->faker->randomElement(Form::THEMES),
            'presentation_style' => 'classic',
            'size' => $this->faker->randomElement(Form::SIZES),
            'border_radius' => $this->faker->randomElement(Form::BORDER_RADIUS),
            'width' => $this->faker->randomElement(Form::WIDTHS),
            'dark_mode' => $this->faker->randomElement(Form::DARK_MODE_VALUES),
            'color' => '#3B82F6',
            'no_branding' => false,
            'uppercase_labels' => true,
            'transparent_background' => false,
            'submit_button_text' => 'שליחה',
            'editable_submissions' => false,
            're_fillable' => false,
            're_fill_button_text' => 'שליחת תגובה נוספת',
            'submitted_text' => '<p>מעולה, התגובה שלכם נשמרה. תודה שהקדשתם מזמנכם.</p>',
            'use_captcha' => false,
            'can_be_indexed' => true,
            'password' => false,
            'tags' => [],
            'editable_submissions_button_text' => 'עריכת תגובה',
            'confetti_on_submission' => false,
            'success_template' => 'success',
            'success_cta_text' => null,
            'success_cta_url' => null,
            'auto_save' => false,
            'seo_meta' => [],
        ];
    }

    /**
     * Given a Notion database list of properties, format them as the front-end does:
     * - Adds id
     * - Adds placeholder, prefill, help
     * - Adds notion_name
     */
    public static function formatProperties($properties): array
    {
        return collect($properties)->map(function ($property) {
            return array_merge($property, [
                'id' => Str::uuid(),
                'placeholder' => $property['name'],
                'prefill' => null,
                'help' => 'מלאו את השדה הזה',
                'notion_name' => $property['name'],
            ]);
        })->toArray();
    }
}
