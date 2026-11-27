<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\WorkspaceController;
use App\Models\User;
use App\Service\Auth\AccountPhone;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Compact workspace representation for backoffice list views.
 *
 * Answers the three questions an operator actually opens this tab with: what
 * plan is this account on, who do I contact about it, and is anyone using it.
 *
 * Every count here comes from an aggregate column selected by
 * WorkspaceController — never from the model's cached accessors, which both
 * cost a query per row and can be up to 15 minutes stale.
 */
class WorkspaceSummaryResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'icon' => $this->icon,
            // Effective billing tier (free / lite / basic / pro / enterprise).
            // A trial is orthogonal — it can sit on any tier — so it travels
            // as its own flag rather than overwriting the plan.
            'plan' => $this->plan_tier ?: 'free',
            'partners' => $this->backoffice_partner_connections ?? [],
            'is_pro' => (bool) $this->is_pro,
            'is_enterprise' => (bool) $this->is_enterprise,
            'is_trialing' => (bool) $this->is_trialing,
            'is_yearly_plan' => (bool) $this->is_yearly_plan,
            'members_count' => $this->whenCounted('members'),
            'owners_count' => $this->whenCounted('owners'),
            'forms_count' => $this->whenCounted('forms'),
            // Newest form in the workspace: the cheapest honest signal of
            // whether an account is alive or a stalled signup.
            'last_form_at' => $this->when(
                $this->last_form_at !== null,
                fn () => $this->asIso($this->last_form_at),
            ),
            'owners' => $this->when(
                $this->relationLoaded('owners'),
                fn () => $this->owners
                    ->take(WorkspaceController::OWNERS_PREVIEW)
                    ->map(fn (User $owner) => [
                        'id' => $owner->id,
                        'name' => $owner->name,
                        'email' => $owner->email,
                        ...AccountPhone::fields($owner->phone),
                    ])->values(),
            ),
            'created_at' => $this->asIso($this->created_at),
        ];
    }

    /**
     * Aggregate columns come back as raw driver strings on some connections
     * and as Carbon instances on others, so normalise before serialising.
     */
    private function asIso($value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        if ($value instanceof \DateTimeInterface) {
            return \Illuminate\Support\Carbon::instance($value)->toIso8601String();
        }

        try {
            return \Illuminate\Support\Carbon::parse($value)->toIso8601String();
        } catch (\Throwable) {
            return null;
        }
    }
}
