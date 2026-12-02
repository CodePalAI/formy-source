<?php

namespace App\Service\Studio;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use Illuminate\Database\Eloquent\Model;

/**
 * Studio events in the shared audit trail (`admin_audit_logs`), filed under
 * the workspace category with the workspace id, so they sit beside the rest
 * of what happened in that workspace. Never throws: an audit write failing
 * must not fail the action it describes.
 */
class StudioAudit
{
    public const UPLOADED = 'studio.document.uploaded';
    public const DELETED = 'studio.document.deleted';
    public const DOWNLOADED = 'studio.document.downloaded';
    public const DOCUMENT_ROLLED_BACK = 'studio.document.rolled_back';
    public const RUN_CREATED = 'studio.run.created';
    public const RUN_APPROVED = 'studio.run.approved';
    public const RUN_EXECUTED = 'studio.run.executed';
    public const RUN_ROLLED_BACK = 'studio.run.rolled_back';
    public const ITEM_APPROVED = 'studio.run.item_approved';
    public const ITEM_REJECTED = 'studio.run.item_rejected';
    public const EXPORTED = 'studio.exported';
    public const CHECK_CREATED = 'studio.check.created';
    public const CHECK_REMOVED = 'studio.check.removed';
    public const HISTORY_HIDDEN = 'studio.history.hidden';
    public const LIBRARY_CLONED = 'studio.library.cloned';
    public const IMPORTED_AS_FORM = 'studio.document.imported_as_form';
    public const TEMPLATE_SAVED = 'studio.template.saved';
    public const TEMPLATE_DELETED = 'studio.template.deleted';
    public const CHAT_ASKED = 'studio.chat.asked';
    public const PROFILE_UPDATED = 'studio.profile.updated';

    private const SUMMARIES = [
        self::UPLOADED => 'uploaded',
        self::DELETED => 'deleted',
        self::DOWNLOADED => 'downloaded',
        self::DOCUMENT_ROLLED_BACK => 'document_rolled_back',
        self::RUN_CREATED => 'run_created',
        self::RUN_APPROVED => 'run_approved',
        self::RUN_EXECUTED => 'run_executed',
        self::RUN_ROLLED_BACK => 'run_rolled_back',
        self::ITEM_APPROVED => 'item_approved',
        self::ITEM_REJECTED => 'item_rejected',
        self::EXPORTED => 'exported',
        self::CHECK_CREATED => 'check_created',
        self::CHECK_REMOVED => 'check_removed',
        self::HISTORY_HIDDEN => 'history_hidden',
        self::LIBRARY_CLONED => 'library_cloned',
        self::IMPORTED_AS_FORM => 'imported_as_form',
        self::TEMPLATE_SAVED => 'template_saved',
        self::TEMPLATE_DELETED => 'template_deleted',
        self::CHAT_ASKED => 'chat_asked',
        self::PROFILE_UPDATED => 'profile_updated',
    ];

    public static function record(string $action, int $workspaceId, ?User $actor, Model|string|null $target = null, array $meta = []): void
    {
        $options = [
            'category' => AdminAuditLog::CATEGORY_WORKSPACE,
            'workspace_id' => $workspaceId,
            'summary' => trans('studio.audit.' . (self::SUMMARIES[$action] ?? 'run_created'), [], 'en'),
            'meta' => $meta,
        ];

        if ($actor !== null) {
            $options['actor'] = $actor;
        }

        if ($target instanceof Model) {
            $options['target'] = $target;
        } elseif (is_string($target)) {
            $options['target'] = $target;
        }

        AuditLogger::record($action, $options);
    }
}
