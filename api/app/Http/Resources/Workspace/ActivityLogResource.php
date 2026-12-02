<?php

namespace App\Http\Resources\Workspace;

use App\Models\AdminAuditLog;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One row of the activity log as its *owner* is allowed to see it.
 *
 * This is a deliberately narrow re-projection of the same table the admin
 * console reads through {@see \App\Http\Resources\Admin\Backoffice\AuditLogResource},
 * and the two must not converge. That one serves operators debugging the
 * platform and shows everything the row holds; this one is handed to a
 * customer, so it names the fields it will emit instead of the fields it will
 * hide. An allowlist stays correct when a future column is added to the table;
 * a denylist silently starts leaking it.
 *
 * Three things are withheld on purpose:
 *
 *  - Every request-context column (`ip`, `user_agent`, `session_id`, `country`,
 *    `device`, `browser`, `platform`, `url`, `referrer`, `search_query`).
 *    On a `submission.created` row this context describes the *respondent*,
 *    and handing the form's owner a per-response fingerprint is the exact
 *    thing a questionnaire promising anonymity must not do. The audit writer
 *    already scrubs these for protected forms; not selecting them here means
 *    the promise does not depend on that scrub having run.
 *  - Staff identity. Access by Formy personnel is shown — concealing it would
 *    make the log a half-truth — but as a role, never as a named human. Which
 *    employee opened a support session is our internal record, not the
 *    customer's, and naming them serves no purpose the role does not.
 *  - The English `summary` column. It is written by observers for operators;
 *    the customer-facing sentence is rendered from `action` by the client, in
 *    the reader's own language.
 */
class ActivityLogResource extends JsonResource
{
    /**
     * Meta keys a customer may read.
     *
     * `meta` is free-form and written by many observers, so it is filtered by
     * key rather than passed through. The rule for adding one: it must
     * describe the *object* acted on, never a person and never the content of
     * an answer. `AdminController::log()`, for instance, writes an
     * `impersonated_user` email into meta on rows this endpoint does not
     * serve — the allowlist is what keeps that true if it ever writes one it
     * does.
     */
    public const VISIBLE_META_KEYS = [
        'form_id',
        'form_slug',
        'form_title',
        'title',
        'slug',
        'status',
        'status_from',
        'status_to',
        'visibility',
        'integration_id',
        'template_source',
        'category',
        'changed',
        'name',
    ];

    public function toArray($request): array
    {
        return [
            'id' => (string) $this->id,
            'action' => $this->action,
            'category' => $this->category,
            'actor' => $this->actorPayload(),
            'context' => $this->visibleMeta(),
            'occurred_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }

    /**
     * Who acted, reduced to the coarsest answer that is still useful.
     *
     * `member` is the only branch that carries a name, because a workspace
     * admin reading "who deleted the form" needs to tell colleagues apart. The
     * other three are categories, not identities:
     *
     *  - `staff`    Formy personnel, including anyone acting through an
     *               impersonated session. Reported, never named.
     *  - `respondent` Nobody was authenticated and the row is about a
     *               submission — so the actor is the person filling the form
     *               in. Returning a category here rather than `null` is what
     *               lets the UI say "a response was received" instead of
     *               implying an unknown operator did something.
     *  - `system`   No actor and not a submission: a scheduled job, a
     *               retention prune, a webhook.
     *
     * Email is never returned in any branch, including `member`. The owner
     * already has the member list; the log does not need to be a second copy
     * of it.
     *
     * @return array{type: string, name: string|null}
     */
    private function actorPayload(): array
    {
        // Order matters: staff first. An impersonated session carries the
        // *customer's* actor_id, so checking for a member before checking for
        // an impersonator would report a support session as the customer
        // acting on their own account — the one reading this log most needs
        // that to be distinguishable.
        if ($this->actor_role !== null || $this->impersonator_id !== null) {
            return ['type' => 'staff', 'name' => null];
        }

        if ($this->actor_id !== null || $this->actor_name !== null) {
            return ['type' => 'member', 'name' => $this->actor_name];
        }

        if (str_starts_with((string) $this->action, 'submission.')) {
            return ['type' => 'respondent', 'name' => null];
        }

        return ['type' => 'system', 'name' => null];
    }

    /**
     * The meta payload reduced to {@see self::VISIBLE_META_KEYS}, with scalar
     * values only.
     *
     * The scalar check is the second half of the guarantee: a key on the
     * allowlist could later be written as a nested array carrying more than
     * its name suggests, and a customer-facing endpoint should not ship a
     * structure it has not looked inside. `changed` is the one legitimate
     * list, so flat arrays of scalars are kept and anything deeper is dropped.
     *
     * @return array<string, mixed>
     */
    private function visibleMeta(): array
    {
        $meta = $this->meta;

        if (!is_array($meta)) {
            return [];
        }

        $visible = [];

        foreach (self::VISIBLE_META_KEYS as $key) {
            if (!array_key_exists($key, $meta)) {
                continue;
            }

            $value = $meta[$key];

            if (is_scalar($value) || $value === null) {
                $visible[$key] = $value;
                continue;
            }

            if (is_array($value) && $value === array_filter($value, 'is_scalar')) {
                $visible[$key] = array_values($value);
            }
        }

        return $visible;
    }
}
