<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeEvent;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Throwable;

/**
 * Writes the employee-onboarding activity log. Every view of a document,
 * download, approval, return, send and settings change goes through here.
 *
 * Meta carries names, states, counts and channels only: never a document's
 * content, an extracted value, a phone number, an email or an ID number.
 */
class EmployeeAudit
{
    public function record(
        int $workspaceId,
        ?EmployeeCase $case,
        string $action,
        array $meta = [],
        ?User $actor = null,
        string $actorType = EmployeeEvent::ACTOR_USER,
        ?string $subjectType = null,
        string|int|null $subjectId = null,
        ?Request $request = null,
    ): EmployeeEvent {
        $request ??= request();
        $ip = $request?->ip();

        // An impersonated session acts as the account it impersonates; the
        // log must still say who was really at the keyboard.
        $impersonator = self::impersonatorId();
        if ($impersonator !== null) {
            $meta['impersonator_id'] = $impersonator;
        }

        return EmployeeEvent::query()->create([
            'workspace_id' => $workspaceId,
            'case_id' => $case?->id,
            'actor_type' => $actor !== null ? EmployeeEvent::ACTOR_USER : $actorType,
            'actor_user_id' => $actor?->id,
            'action' => $action,
            'subject_type' => $subjectType,
            'subject_id' => $subjectId === null ? null : (string) $subjectId,
            'meta' => $meta === [] ? null : $meta,
            'ip_hash' => $ip ? hash('sha256', config('app.key') . '|' . $ip) : null,
            'created_at' => now(),
        ]);
    }

    private static function impersonatorId(): ?int
    {
        try {
            $guard = Auth::guard('api');
            if (! method_exists($guard, 'payload') || ! $guard->check()) {
                return null;
            }
            $payload = $guard->payload();
            if (! $payload->get('impersonating') && ! $payload->get('admin_impersonating')) {
                return null;
            }
            $id = $payload->get('impersonator_id');

            return is_numeric($id) ? (int) $id : null;
        } catch (Throwable) {
            return null;
        }
    }
}
