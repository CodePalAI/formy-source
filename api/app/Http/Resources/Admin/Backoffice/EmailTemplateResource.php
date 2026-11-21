<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @property EmailTemplate $resource
 */
class EmailTemplateResource extends JsonResource
{
    /**
     * The editor needs every locale's blocks; the list needs none of them.
     *
     * Sending the bodies in the list view would make it the largest payload in
     * the backoffice for data the table never renders, so `content` is opt-in
     * via `withContent()` rather than inferred from the route.
     */
    private bool $withContent = false;

    public function withContent(bool $with = true): static
    {
        $this->withContent = $with;

        return $this;
    }

    public function toArray(Request $request): array
    {
        $payload = [
            'uuid' => $this->resource->uuid,
            'key' => $this->resource->key,
            'name' => $this->resource->name,
            'description' => $this->resource->description,
            'category' => $this->resource->category,
            'advertising_label_enabled' => $this->resource->advertising_label_enabled,
            'trigger_key' => $this->resource->trigger_key,
            'trigger_label' => EmailTriggerRegistry::find($this->resource->trigger_key)['label'] ?? null,
            'body_format' => $this->resource->body_format,
            'default_locale' => $this->resource->default_locale,
            'locales' => $this->resource->locales(),
            'from_name' => $this->resource->from_name,
            'from_email' => $this->resource->from_email,
            'reply_to' => $this->resource->reply_to,
            'status' => $this->resource->status,
            'is_system' => (bool) $this->resource->is_system,
            'version' => $this->resource->version,
            'last_validated_at' => $this->resource->last_validated_at?->toIso8601String(),
            // Cast so an empty result is `{}` in JSON rather than `[]`, which
            // the client would otherwise have to special-case.
            'validation_errors' => (object) ($this->resource->validation_errors ?: []),
            'updated_at' => $this->resource->updated_at?->toIso8601String(),
            'updated_by' => $this->whenLoaded('editor', fn () => $this->resource->editor?->name),
        ];

        if ($this->withContent) {
            $payload['content'] = (object) ($this->resource->content ?: []);
            $payload['variables'] = EmailTriggerRegistry::variablesFor($this->resource->trigger_key);
            $payload['sample_data'] = EmailTriggerRegistry::sampleDataFor($this->resource->trigger_key);
        }

        return $payload;
    }
}
