<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One journey, with its steps.
 *
 * `sends` is exposed rather than left to the client to infer from the status,
 * because "shadow" is the state most likely to be misread: it looks live in a
 * list, enrols like a live journey, and mails nobody. The flag the engine
 * itself checks is the one shown.
 */
class EmailAutomationResource extends JsonResource
{
    public function toArray($request): array
    {
        $trigger = EmailTriggerRegistry::all()[$this->trigger_event] ?? null;
        $templateStatuses = $this->templateStatuses();

        return [
            'uuid' => $this->uuid,
            'key' => $this->key,
            'name' => $this->name,
            'description' => $this->description,
            'trigger_event' => $this->trigger_event,
            'trigger_label' => $trigger['label'] ?? $this->trigger_event,
            'trigger_category' => $trigger['category'] ?? null,
            'trigger_filters' => $this->trigger_filters,
            'recovery_purpose' => $this->recovery_purpose,
            'recovery_purpose_label' => $this->resource->recoveryPurpose()?->label(),
            'exit_events' => $this->exit_events ?? [],
            'goal_event' => $this->goal_event,
            'goal_window_hours' => $this->goal_window_hours,
            'reentry_policy' => $this->reentry_policy,
            'quiet_hours' => $this->quiet_hours,
            'status' => $this->status,
            'sends' => $this->sends(),
            'is_system' => (bool) $this->is_system,
            'is_customized' => $this->resource->isCustomized(),
            'customized_at' => $this->customized_at?->toIso8601String(),
            'customized_by' => $this->whenLoaded('customizer', fn () => $this->customizer ? [
                'id' => $this->customizer->id,
                'name' => $this->customizer->name,
            ] : null),
            'steps' => $this->whenLoaded('steps', fn () => $this->steps->map(fn (EmailAutomationStep $step) => [
                'id' => $step->id,
                'position' => $step->position,
                'type' => $step->type,
                'template_key' => $step->template_key,
                'template_status' => $step->type === EmailAutomationStep::TYPE_SEND
                    ? ($templateStatuses[$step->template_key] ?? 'missing')
                    : null,
                'wait_minutes' => $step->wait_minutes,
                'conditions' => $step->conditions ?? [],
                'summary' => $step->summary(),
            ])->values()),
            'health' => $this->whenLoaded('steps', fn () => $this->health($templateStatuses)),
            'runs_count' => $this->whenCounted('runs'),
            'active_runs_count' => $this->when(
                isset($this->active_runs_count),
                fn () => (int) $this->active_runs_count
            ),
            'created_by' => $this->whenLoaded('creator', fn () => $this->creator ? [
                'id' => $this->creator->id,
                'name' => $this->creator->name,
                'email' => $this->creator->email,
            ] : null),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }

    /**
     * Status of every template the steps point at, keyed by template key.
     *
     * One query for the whole journey rather than one per step — and a key that
     * resolves to nothing is simply absent, which the caller reads as missing.
     *
     * @return array<string, string>
     */
    private function templateStatuses(): array
    {
        if (! $this->resource->relationLoaded('steps')) {
            return [];
        }

        $keys = $this->steps
            ->where('type', EmailAutomationStep::TYPE_SEND)
            ->pluck('template_key')
            ->filter()
            ->unique()
            ->values();

        if ($keys->isEmpty()) {
            return [];
        }

        return EmailTemplate::query()
            ->whereIn('key', $keys)
            ->pluck('status', 'key')
            ->all();
    }

    /**
     * Problems worth showing before they cost an email.
     *
     * A step pointing at a template that is archived, missing, or still a draft
     * will fail its run at send time. That is now loud when it happens, but the
     * cheapest place to catch it is the screen where somebody is already
     * looking at the journey.
     *
     * @param  array<string, string>  $templateStatuses
     * @return array<int, array{level: string, code: string, step_position: int|null, template_key: string|null}>
     */
    private function health(array $templateStatuses): array
    {
        $issues = [];

        foreach ($this->steps as $step) {
            if ($step->type !== EmailAutomationStep::TYPE_SEND) {
                continue;
            }

            $status = $templateStatuses[$step->template_key] ?? 'missing';

            if ($status === EmailTemplate::STATUS_ACTIVE) {
                continue;
            }

            $issues[] = [
                'level' => 'error',
                'code' => $status === 'missing' ? 'template_missing' : 'template_'.$status,
                'step_position' => $step->position,
                'template_key' => $step->template_key,
            ];
        }

        if ($this->steps->where('type', EmailAutomationStep::TYPE_SEND)->isEmpty()) {
            $issues[] = [
                'level' => 'warning',
                'code' => 'no_send_steps',
                'step_position' => null,
                'template_key' => null,
            ];
        }

        return $issues;
    }
}
