<?php

namespace App\Http\Resources\Admin\Backoffice;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One row of the welcome log: who, which tutorial, and what happened.
 *
 * `delivery` is read from the ledger Meta's callbacks keep current, so a row
 * that says `sent` here can show delivered or read there without the two ever
 * being copied into each other. The number appears only masked. `sms` is the
 * fallback for a number that is not on WhatsApp; null when there was none.
 */
class WhatsappWelcomeSendResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'uuid' => $this->uuid,
            'kind' => $this->kind,
            'status' => $this->status,
            'skip_reason' => $this->skip_reason,
            'error_code' => $this->error_code,
            'attempts' => (int) $this->attempts,
            'source' => $this->source,
            'intent' => $this->intent,
            'template_slug' => $this->template_slug,
            'recipient_masked' => $this->recipient_masked,
            'retryable' => $this->resource->retryable(),
            'user' => $this->whenLoaded('user', fn () => $this->user ? [
                'id' => $this->user->id,
                'name' => $this->user->name,
                'email' => $this->user->email,
            ] : null),
            'requested_by' => $this->whenLoaded('requester', fn () => $this->requester ? [
                'id' => $this->requester->id,
                'name' => $this->requester->name,
            ] : null),
            'rule' => $this->whenLoaded('rule', fn () => $this->rule ? [
                'id' => $this->rule->id,
                'intent' => $this->rule->intent,
                'template_slug' => $this->rule->template_slug,
                'topic' => $this->rule->topic,
            ] : null),
            'delivery' => $this->whenLoaded('delivery', fn () => $this->delivery ? [
                'status' => $this->delivery->status,
                'error_code' => $this->delivery->error_code,
                'sent_at' => $this->delivery->sent_at?->toIso8601String(),
                'delivered_at' => $this->delivery->delivered_at?->toIso8601String(),
                'read_at' => $this->delivery->read_at?->toIso8601String(),
                'failed_at' => $this->delivery->failed_at?->toIso8601String(),
            ] : null),
            'sms' => $this->sms_status === null ? null : [
                'status' => $this->sms_status,
                'reason' => $this->sms_reason,
                'attempts' => (int) $this->sms_attempts,
                'due_at' => $this->sms_due_at?->toIso8601String(),
                'sent_at' => $this->sms_sent_at?->toIso8601String(),
                'delivery' => $this->whenLoaded('smsDelivery', fn () => $this->smsDelivery ? [
                    'status' => $this->smsDelivery->status,
                    'error_code' => $this->smsDelivery->error_code,
                ] : null),
            ],
            'due_at' => $this->due_at?->toIso8601String(),
            'sent_at' => $this->sent_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
