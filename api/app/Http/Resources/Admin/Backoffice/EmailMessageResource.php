<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailResender;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One row of the email log.
 *
 * The recipient address is returned in full. This console is admin-only and the
 * question it exists to answer — "did this person get their email" — cannot be
 * answered by a masked address; an operator handling a support ticket already
 * has the address in front of them.
 *
 * The event timeline is only included when the caller asked for one message,
 * since a hundred-row page would otherwise carry several hundred nested rows to
 * render a status badge that the summary columns already state.
 */
class EmailMessageResource extends JsonResource
{
    /**
     * Whether to compute the resend verdict and the related-record links.
     *
     * Off by default because both cost queries per row, and a hundred-row page
     * of a log nobody is acting on would pay for them a hundred times. The
     * detail view turns them on.
     */
    private bool $withActions = false;

    public function withActions(bool $with = true): self
    {
        $this->withActions = $with;

        return $this;
    }

    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'uuid' => $this->uuid,
            'template_key' => $this->template_key,
            'mailable_class' => $this->mailable_class,
            'category' => $this->category,
            'status' => $this->status,
            'subject' => $this->subject,
            'to_email' => $this->to_email,
            'to_name' => $this->to_name,
            'user_id' => $this->user_id,
            'user' => $this->recipientAccount(),
            'provider' => $this->provider,
            'provider_message_id' => $this->provider_message_id,
            'locale' => $this->locale,
            'open_count' => (int) $this->open_count,
            'click_count' => (int) $this->click_count,
            'error' => $this->error,
            'suppression_reason' => $this->suppression_reason,
            'metadata' => $this->metadata,
            'queued_at' => $this->queued_at?->toIso8601String(),
            'sent_at' => $this->sent_at?->toIso8601String(),
            'delivered_at' => $this->delivered_at?->toIso8601String(),
            'first_opened_at' => $this->first_opened_at?->toIso8601String(),
            'first_clicked_at' => $this->first_clicked_at?->toIso8601String(),
            'bounced_at' => $this->bounced_at?->toIso8601String(),
            'complained_at' => $this->complained_at?->toIso8601String(),
            'failed_at' => $this->failed_at?->toIso8601String(),
            'suppressed_at' => $this->suppressed_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
            'events' => $this->whenLoaded('events', fn () => $this->events->map(fn ($event) => [
                'id' => $event->id,
                'type' => $event->event_type,
                'occurred_at' => $event->occurred_at?->toIso8601String(),
                'metadata' => $event->metadata,
            ])->values()),
            'related' => $this->when($this->withActions, fn () => $this->related()),
            'resend' => $this->when($this->withActions, fn () => $this->resendState()),
            // Only ever present on the detail view, which is the only place
            // that loads it. A hundred-row page carrying a hundred rendered
            // emails would be a multi-megabyte response nobody reads.
            'body' => $this->whenLoaded('body', fn () => $this->body === null ? null : [
                'html' => $this->body->html,
                'text' => $this->body->text,
                'truncated' => (bool) $this->body->truncated,
                'bytes' => (int) $this->body->bytes,
            ]),
        ];
    }

    /**
     * Where this email came from, in a form the panel can link to.
     *
     * The ledger used to be a dead end: a row would say it came from a journey
     * without saying which, so answering "why did this person get this" meant
     * guessing from the template key. Everything here is a uuid the admin
     * router already has a route for.
     *
     * @return array<string, mixed>
     */
    private function related(): array
    {
        $run = $this->email_automation_run_id !== null
            ? EmailAutomationRun::query()
                ->with('automation:id,uuid,key,name')
                ->find($this->email_automation_run_id)
            : null;

        $broadcast = $this->source_type === EmailBroadcast::class && $this->source_id !== null
            ? EmailBroadcast::query()->find($this->source_id)
            : null;

        $template = is_string($this->template_key) && $this->template_key !== ''
            ? EmailTemplate::query()
                ->where('key', $this->template_key)
                ->first(['uuid', 'key', 'name', 'status'])
            : null;

        return [
            'automation' => $run?->automation ? [
                'uuid' => $run->automation->uuid,
                'key' => $run->automation->key,
                'name' => $run->automation->name,
                'run_id' => $run->id,
                'run_status' => $run->status,
            ] : null,
            'broadcast' => $broadcast ? [
                'uuid' => $broadcast->uuid,
                'name' => $broadcast->name,
                'status' => $broadcast->status,
            ] : null,
            'template' => $template ? [
                'uuid' => $template->uuid,
                'key' => $template->key,
                'name' => $template->name,
                'status' => $template->status,
            ] : null,
        ];
    }

    /**
     * Whether this one can be sent again, and why not when it cannot.
     *
     * The reason is a machine code rather than a sentence: the panel is in
     * Hebrew and the phrasing belongs in the locale file, not here.
     *
     * @return array<string, mixed>
     */
    private function resendState(): array
    {
        $resender = app(EmailResender::class);
        $root = $resender->root($this->resource);

        return [
            'reason' => $reason = $resender->blockReason($this->resource),
            'can' => $reason === null,
            'count' => $resender->resendCount($this->resource),
            'limit' => $resender->limit(),
            'original_uuid' => $root->uuid === $this->uuid ? null : $root->uuid,
            'last_resent_at' => $root->metadata['last_resent_at'] ?? null,
        ];
    }

    /**
     * The account behind the address, when there is one.
     *
     * Plenty of mail goes to people who have never had a Formy account — form
     * notifications, signing invitations — so this being `null` is ordinary and
     * not a broken link.
     *
     * @return array{id: int, name: string|null, email: string}|null
     */
    private function recipientAccount(): ?array
    {
        if (! $this->relationLoaded('user') || $this->user === null) {
            return null;
        }

        return [
            'id' => $this->user->id,
            'name' => $this->user->name,
            'email' => $this->user->email,
        ];
    }
}
