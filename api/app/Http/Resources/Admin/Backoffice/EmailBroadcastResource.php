<?php

namespace App\Http\Resources\Admin\Backoffice;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One campaign.
 *
 * `progress` is computed here rather than in the client because it is the
 * number an operator reads first, and two clients computing it slightly
 * differently is how a stalled send comes to look healthy on one screen and
 * not the other.
 */
class EmailBroadcastResource extends JsonResource
{
    public function toArray($request): array
    {
        $resolved = $this->sent_count + $this->failed_count + $this->skipped_count + $this->uncertain_count;

        return [
            'uuid' => $this->uuid,
            'name' => $this->name,
            'description' => $this->description,
            'template_key' => $this->template_key,
            'status' => $this->status,
            'is_editable' => $this->isEditable(),
            'segment' => $this->whenLoaded('segment', fn () => $this->segment ? [
                'uuid' => $this->segment->uuid,
                'key' => $this->segment->key,
                'name' => $this->segment->name,
            ] : null),
            'audience_filter' => $this->audience_filter,
            'audience' => $this->audience(),
            'effective_audience_filter' => $this->audience(),
            'approved_at' => $this->dispatch_snapshot['approved_at'] ?? null,
            'approved_template_version' => $this->dispatch_snapshot['template']['version'] ?? null,
            'approved_template_uuid' => $this->dispatch_snapshot['template']['uuid'] ?? null,
            'membership' => $this->membership(),
            'throttle_per_minute' => $this->throttle_per_minute,
            'context' => $this->context,
            'scheduled_at' => $this->scheduled_at?->toIso8601String(),
            'audience_locked_at' => $this->audience_locked_at?->toIso8601String(),
            'started_at' => $this->started_at?->toIso8601String(),
            'completed_at' => $this->completed_at?->toIso8601String(),
            'paused_at' => $this->paused_at?->toIso8601String(),
            'stopped_reason' => $this->stopped_reason,
            'total_recipients' => $this->total_recipients,
            'sent_count' => $this->sent_count,
            'failed_count' => $this->failed_count,
            'skipped_count' => $this->skipped_count,
            'uncertain_count' => $this->uncertain_count,
            'remaining' => max(0, $this->total_recipients - $resolved),
            // Null before the audience is locked: there is no denominator yet,
            // and 0% would read as "started and going nowhere".
            'progress' => $this->total_recipients > 0
                ? round(($resolved / $this->total_recipients) * 100, 1)
                : null,
            'created_by' => $this->whenLoaded('creator', fn () => $this->creator ? [
                'id' => $this->creator->id,
                'name' => $this->creator->name,
                'email' => $this->creator->email,
            ] : null),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
