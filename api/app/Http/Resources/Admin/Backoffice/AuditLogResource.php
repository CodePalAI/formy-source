<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\AdminAuditLog;
use App\Service\Auth\AccountPhone;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One row of the platform event log.
 *
 * Identity is served from the snapshot columns first and the relation second.
 * That order is the point: a guest row has no actor to join to, and a deleted
 * account's rows keep the name and email here and nowhere else — which is
 * exactly when someone is reading this table.
 *
 * `target` is populated by {@see \App\Http\Controllers\Admin\Backoffice\AuditLogController}
 * in one batched pass per page — resolving it here would be an N+1 across the
 * whole list.
 */
class AuditLogResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'category' => $this->category,
            'action' => $this->action,
            'actor_id' => $this->actor_id,
            'actor_role' => $this->actor_role,
            'actor_type' => $this->actor_type,
            'actor' => $this->actorPayload(),
            'impersonator_id' => $this->impersonator_id,
            'target_type' => $this->target_type,
            'target_id' => $this->target_id,
            'target' => $this->target(),
            'workspace_id' => $this->workspace_id,
            'status' => $this->status,
            'summary' => $this->localizedSummary(),
            'detail' => $this->recordedDetail(),
            'url' => $this->url,
            'route' => $this->route,
            'method' => $this->method,
            'referrer' => $this->referrer,
            'search_query' => $this->search_query,
            'session_id' => $this->session_id,
            'meta' => $this->meta,
            'ip' => $this->ip,
            'country' => $this->country,
            'device' => $this->device,
            'browser' => $this->browser,
            'platform' => $this->platform,
            'duration_ms' => $this->duration_ms,
            'user_agent' => $this->user_agent,
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }

    /**
     * Who acted, or `null` for a guest.
     *
     * The live user wins when it is loaded — a renamed account should read
     * under its current name — but the snapshot is what keeps the row legible
     * once the account is gone, so it is the fallback rather than an
     * afterthought. `deleted` tells the console which of the two it is looking
     * at, so it can say so instead of silently presenting stale identity as
     * current.
     *
     * @return array{id: int|null, name: string|null, email: string|null, deleted: bool}|null
     */
    private function actorPayload(): ?array
    {
        $live = $this->relationLoaded('actor') ? $this->actor : null;

        if ($live) {
            return [
                'id' => $live->id,
                'name' => $live->name,
                'email' => $live->email,
                'deleted' => false,
            ];
        }

        if ($this->actor_name === null && $this->actor_email === null) {
            return null;
        }

        return [
            'id' => $this->actor_id,
            'name' => $this->actor_name,
            'email' => $this->actor_email,
            // The row named someone the users table no longer has.
            'deleted' => $this->actor_id === null,
        ];
    }

    /**
     * Resolved subject of the action, or `null` for the system-level actions
     * that have no target at all.
     *
     * `state` is a three-way answer on purpose. `found` and `missing` are both
     * facts; `unknown` means this endpoint has no resolver for the type and is
     * declining to claim the row's subject was deleted when it simply cannot
     * tell. An audit log that reports "deleted" for something it never looked
     * up is worse than one that says nothing.
     *
     * @return array{type: string|null, raw_type: string, id: string|null, label: string|null, reference: string|null, state: string|null, trashed: bool, phone: string|null, phone_display: string|null}|null
     */
    private function target(): ?array
    {
        $rawType = trim((string) $this->target_type);
        if ($rawType === '') {
            return null;
        }

        return [
            'type' => $this->getAttribute('target_kind'),
            'raw_type' => $rawType,
            'id' => $this->target_id,
            'label' => $this->getAttribute('target_label'),
            'reference' => $this->getAttribute('target_reference'),
            'state' => $this->getAttribute('target_state'),
            'trashed' => (bool) $this->getAttribute('target_trashed'),
            // Only user targets carry one; null everywhere else.
            ...AccountPhone::fields($this->getAttribute('target_phone')),
        ];
    }

    /**
     * The localized sentence shown in the table.
     *
     * Deliberately never the raw `summary` column: that is written by callers
     * in English, and the console is Hebrew-first — an operator scanning a
     * Hebrew table should not hit a developer's note mid-row. The raw value is
     * still available, as {@see self::recordedDetail()}, on the technical detail
     * panel where the IP and metadata live.
     *
     * When there is no sentence for the action, this is `null` rather than a
     * generic "an administrative action was performed". Because *no* action key
     * ever resolved, that fallback printed the identical string on every single
     * row, which buried the handful of rows that carried real detail. `null`
     * renders as an em dash and costs the operator nothing.
     */
    private function localizedSummary(): ?string
    {
        // A per-action sentence describes a success. Reusing it for a rejected
        // attempt would state the opposite of what happened, so a failure says
        // nothing here rather than something false; the status badge and the
        // recorded detail carry that story instead.
        if ($this->status === AdminAuditLog::STATUS_FAILURE) {
            return null;
        }

        return $this->actionSentence();
    }

    /**
     * Whatever the caller recorded on the row — usually the only place a reason
     * for a rejected action exists at all. Technical, untranslated, and shown
     * alongside `meta` rather than in the table.
     */
    private function recordedDetail(): ?string
    {
        $stored = trim((string) $this->summary);

        return $stored === '' ? null : $stored;
    }

    /**
     * Look up `messages.admin.audit.actions.<action>`.
     *
     * The action keys contain dots (`user.block`), and `trans()` treats a dot as
     * a nesting separator: it walked `actions → user → block`, found nothing,
     * and handed back the key — so every one of these sentences had been
     * unreachable and every row fell through to the generic fallback. Fetching
     * the group as an array and indexing it directly is the only way to read a
     * key that itself contains dots. Replacements still apply, because `trans()`
     * walks array lines recursively.
     */
    private function actionSentence(): ?string
    {
        $meta = is_array($this->meta) ? $this->meta : [];

        $sentences = trans('messages.admin.audit.actions', [
            'days' => $meta['days'] ?? '',
            'tier' => $meta['tier'] ?? $meta['requested_tier'] ?? $meta['resolved_plan_tier'] ?? '',
            // Pre-rendered at log time (see AdminController::offerPlanSubscription):
            // the amount/unit pair cannot be pluralised into "חודשיים" here
            // without re-deriving the moderator's original input.
            'duration' => $meta['duration_label'] ?? '',
            'title' => $meta['title'] ?? $meta['form_title'] ?? '',
            'integration' => $meta['integration_id'] ?? '',
            'name' => $meta['name'] ?? '',
        ]);

        if (!is_array($sentences)) {
            return null;
        }

        $sentence = $sentences[(string) $this->action] ?? null;

        return is_string($sentence) && $sentence !== '' ? $sentence : null;
    }
}
