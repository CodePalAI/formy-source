<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admin;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Services\Evidence\Core\Digest;
use Illuminate\Http\Request;
use Throwable;

final class EvidenceAdminAudit
{
    public function record(Request $request, string $action, array $meta = [], string $status = AdminAuditLog::STATUS_SUCCESS, mixed $targetId = null): void
    {
        try {
            $user = $request->user();
            $role = (string) $request->attributes->get('evidence_role', 'unknown');
            AdminAuditLog::query()->create([
                'category' => AdminAuditLog::CATEGORY_SECURITY,
                'actor_id' => $user?->id,
                'actor_role' => $role,
                'actor_type' => $user instanceof User && (bool) $user->admin ? AdminAuditLog::ACTOR_ADMIN : AdminAuditLog::ACTOR_USER,
                'actor_name' => $user?->name,
                'actor_email' => $user?->email,
                'action' => 'evidence.' . $action,
                'target_type' => 'evidence.signing_service',
                'target_id' => $targetId === null ? null : (string) $targetId,
                'status' => $status,
                'summary' => 'Signing service admin action: ' . $action,
                'route' => optional($request->route())->getName(),
                'method' => $request->method(),
                'url' => $request->path(),
                'ip' => $request->ip(),
                'user_agent' => substr((string) $request->userAgent(), 0, 1000),
                'meta' => array_merge(['evidence_role' => $role], $this->sanitize($meta)),
            ]);
        } catch (Throwable) {
            // Audit must never make an emergency control path unavailable.
        }
    }

    /** @return array<string, mixed> */
    private function sanitize(array $meta): array
    {
        foreach (['note', 'remediation', 'emergency_reason'] as $field) {
            if (array_key_exists($field, $meta) && is_string($meta[$field])) {
                $meta[$field . '_digest'] = Digest::of($meta[$field]);
                $meta[$field . '_length'] = mb_strlen($meta[$field]);
                $meta[$field] = mb_substr($meta[$field], 0, 2000);
            }
        }

        return $meta;
    }
}
