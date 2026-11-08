<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Services\Messaging\Welcome\WelcomeRules;
use App\Services\Messaging\Welcome\WelcomeVideoCheck;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One welcome rule as the admin screen edits it, with the URLs it will
 * actually send resolved, and the last video check if one is cached.
 */
class WhatsappWelcomeRuleResource extends JsonResource
{
    public function toArray($request): array
    {
        $video = WelcomeRules::absoluteUrl($this->video_url);

        return [
            'id' => $this->id,
            'intent' => $this->intent,
            'template_slug' => $this->template_slug,
            'topic' => $this->topic,
            'video_url' => $this->video_url,
            'video_absolute_url' => $video,
            'poster_url' => $this->poster_url,
            'poster_absolute_url' => WelcomeRules::absoluteUrl($this->poster_url),
            'continue_path' => $this->continue_path,
            'continue_example' => WelcomeRules::continueSuffix(
                $this->continue_path,
                $this->template_slug ?? ($this->intent === 'template' ? 'example-template' : null),
                $this->intent === 'default' ? 'general' : $this->intent,
            ),
            'enabled' => (bool) $this->enabled,
            'is_default' => (bool) $this->is_default,
            'video_check' => $video === null ? null : app(WelcomeVideoCheck::class)->cached($video),
            'updated_by' => $this->whenLoaded('editor', fn () => $this->editor ? [
                'id' => $this->editor->id,
                'name' => $this->editor->name,
            ] : null),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
