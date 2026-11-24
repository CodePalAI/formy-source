<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Auth\AccountPhone;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One workspace, expanded: its membership (with the pivot role that says who
 * to contact) and the forms it holds.
 *
 * Both collections are capped by the controller. `*_count` reports the real
 * total so the UI can say "showing the first N of M" instead of quietly
 * truncating.
 */
class WorkspaceDetailResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'icon' => $this->icon,
            'plan' => $this->plan_tier ?: 'free',
            'is_trialing' => (bool) $this->is_trialing,
            'members_count' => (int) ($this->members_count ?? 0),
            'forms_count' => (int) ($this->forms_count ?? 0),
            'created_at' => optional($this->created_at)?->toIso8601String(),
            'members' => $this->users->map(fn (User $member) => [
                'id' => $member->id,
                'name' => $member->name,
                'email' => $member->email,
                ...AccountPhone::fields($member->phone),
                'role' => $member->pivot?->role,
                'is_verified' => $member->email_verified_at !== null,
                'is_blocked' => $member->blocked_at !== null,
            ])->values(),
            'forms' => $this->forms->map(fn (Form $form) => [
                'id' => $form->id,
                'slug' => $form->slug,
                'title' => $form->title,
                'visibility' => $form->visibility,
                'created_at' => optional($form->created_at)?->toIso8601String(),
            ])->values(),
        ];
    }
}
