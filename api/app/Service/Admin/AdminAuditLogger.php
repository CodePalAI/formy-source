<?php

namespace App\Service\Admin;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use Illuminate\Database\Eloquent\Model;

/**
 * The admin/moderator slice of the audit trail.
 *
 * This is now a thin front door onto {@see \App\Service\Audit\AuditLogger},
 * which every category writes through — request context (URL, device, visitor
 * id, impersonator) is captured in one place, so an admin row and a page-view
 * row are directly comparable on the same screen instead of the admin rows
 * being the only ones missing half their columns.
 *
 * What is kept from the original is the one rule that differs: an admin action
 * requires an authenticated actor, and a call without one is dropped rather
 * than recorded as a guest. Attributing a moderator action to nobody would be
 * worse than not recording it at all.
 */
class AdminAuditLogger
{
    /**
     * @param  array<string, mixed>  $meta
     */
    public static function log(
        string $action,
        ?User $actor = null,
        Model|string|null $targetType = null,
        string|int|null $targetId = null,
        ?string $summary = null,
        array $meta = [],
        string $status = AdminAuditLog::STATUS_SUCCESS,
    ): ?AdminAuditLog {
        $actor = $actor ?? auth()->user();
        if (!$actor instanceof User) {
            // Audit log requires an authenticated actor; without one we
            // skip silently. The caller is responsible for upstream auth.
            return null;
        }

        return AuditLogger::record($action, [
            'category' => AdminAuditLog::CATEGORY_ADMIN,
            'actor' => $actor,
            'target' => $targetType,
            'target_id' => $targetId,
            'summary' => $summary,
            'meta' => $meta,
            'status' => $status,
        ]);
    }

    /**
     * Convenience wrapper for actions that fail an authorization or state
     * guard (e.g. attempting to block an admin). Records the rejection so
     * we can audit attempted misuse.
     *
     * @param  array<string, mixed>  $meta
     */
    public static function logFailure(
        string $action,
        ?User $actor = null,
        Model|string|null $targetType = null,
        string|int|null $targetId = null,
        ?string $summary = null,
        array $meta = [],
    ): ?AdminAuditLog {
        return self::log(
            $action,
            $actor,
            $targetType,
            $targetId,
            $summary,
            $meta,
            AdminAuditLog::STATUS_FAILURE,
        );
    }
}
