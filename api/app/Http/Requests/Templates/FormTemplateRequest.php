<?php

namespace App\Http\Requests\Templates;

use App\Models\Template;
use App\Service\Payments\PaymentBlock;
use App\Service\Templates\TemplateContentFiles;
use Closure;
use Illuminate\Foundation\Http\FormRequest;

class FormTemplateRequest extends FormRequest
{
    private const LIST_FIELDS = [
        'types',
        'industries',
        'related_templates',
        'questions',
    ];

    public const IGNORED_KEYS = [
        'id',
        'creator',
        'cleanings',
        'closes_at',
        'deleted_at',
        'updated_at',
        'form_pending_submission_key',
        'is_closed',
        'is_pro',
        'is_password_protected',
        // The flag above was already stripped, but the plaintext value was not.
        // `forms.password` holds the raw string (`ProtectedForm` compares
        // `hash('sha256', $form->password)`), so templating a password-protected
        // form copied that password into `structure` -- and a publicly listed
        // template hands it to everyone.
        'password',
        'last_edited_human',
        'max_number_of_submissions_reached',
        // Whether the author's own payment connection can take payments now.
        'payment_state',
        'removed_properties',
        'creator_id',
        'extra',
        'workspace',
        'workspace_id',
        'submissions',
        'submissions_count',
        'views',
        'views_count',
        'visibility',
        'webhook_url',
    ];

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, mixed>
     */
    public function rules()
    {
        $slugRule = '';
        $templateId = $this->route('id');
        if ($templateId !== null) {
            $slugRule = ',' . $templateId;
        }

        return [
            'form' => 'required|array',
            'publicly_listed' => 'sometimes|boolean',
            'name' => 'required|string|max:60',
            'slug' => ['required', 'string', 'alpha_dash', 'unique:templates,slug' . $slugRule, $this->unownedSlugRule($templateId)],
            'short_description' => 'required|string|max:1000',
            'description' => 'required|string',
            'image_url' => 'required|string|max:2048',
            'types' => 'nullable|array',
            'industries' => 'nullable|array',
            'related_templates' => 'nullable|array',
            'questions' => 'array',
        ];
    }

    /**
     * Formy: the API serves a slug that a template file owns
     * (client/data/templates/content/<slug>.json with "origin": "formy") from
     * that file, whatever row has the slug, so a new or renamed template cannot
     * take it. A template keeps a slug it already has: the controller refuses
     * an edit to the system row the file owns, and a template that had the slug
     * before the file owned it still saves.
     */
    private function unownedSlugRule(mixed $templateId): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail) use ($templateId): void {
            if (!is_string($value) || !app(TemplateContentFiles::class)->isOwned($value)) {
                return;
            }
            if ($templateId !== null && Template::whereKey($templateId)->value('slug') === $value) {
                return;
            }
            $fail(trans('messages.template.slug_owned_by_repo', ['slug' => $value]));
        };
    }

    public function getTemplate(): Template
    {
        $template = new Template($this->getMutableAttributes(includeOptionalListFields: true));
        $template->creator_id = $this->user()?->id;

        return $template;
    }

    public function getUpdateAttributes(): array
    {
        return $this->getMutableAttributes(includeOptionalListFields: false);
    }

    private function getMutableAttributes(bool $includeOptionalListFields): array
    {
        $attributes = [
            'name' => $this->input('name'),
            'slug' => $this->input('slug'),
            'short_description' => $this->input('short_description'),
            'description' => $this->input('description'),
            'image_url' => $this->input('image_url'),
            'structure' => $this->cleanFormStructure($this->input('form', [])),
        ];

        foreach (self::LIST_FIELDS as $key) {
            if ($includeOptionalListFields || $this->has($key)) {
                $attributes[$key] = $this->arrayInput($key);
            }
        }

        if ($this->canSetPubliclyListed() && $this->has('publicly_listed')) {
            $attributes['publicly_listed'] = $this->boolean('publicly_listed');
        }

        return $attributes;
    }

    private function cleanFormStructure(array $structure): array
    {
        foreach (self::IGNORED_KEYS as $key) {
            unset($structure[$key]);
        }

        // Suggesting past answers is a decision about one form's respondents,
        // and a template is published to authors who have never met them.
        // Carrying the setting across would opt every one of them in silently.
        if (isset($structure['properties']) && is_array($structure['properties'])) {
            $structure['properties'] = collect($structure['properties'])
                ->map(function ($property) {
                    if (is_array($property)) {
                        unset($property['suggest_past_answers']);
                    }

                    return $property;
                })
                ->all();

            // A payment connection is one business's terminal: an author who
            // uses the template chooses their own.
            $structure['properties'] = PaymentBlock::withoutConnections($structure['properties']);
        }

        return $structure;
    }

    private function arrayInput(string $key): array
    {
        $value = $this->input($key);

        return is_array($value) ? $value : [];
    }

    private function canSetPubliclyListed(): bool
    {
        $user = $this->user();

        return $user !== null && ($user->admin || $user->template_editor);
    }
}
