<?php

declare(strict_types=1);

namespace App\Service\Forms;

use App\Models\Workspace;

/**
 * Resolves the display name respondents see in the From header of a form
 * email.
 *
 * A workspace name is only a good sender when the owner actually chose it.
 * Auto-provisioned workspaces (`EnsureUserHasWorkspace`,
 * `WorkspaceInviteService`) are seeded with a generic literal, and shipping
 * that as the From name means respondents receive "a copy of your answers"
 * from a sender called "My workspace" — which is what happened in production.
 *
 * So: use the workspace name when it carries real signal, otherwise fall back
 * to the product name. The generic literals below must stay in sync with the
 * defaults in `EnsureUserHasWorkspace` and `WorkspaceInviteService`, and with
 * the 2026_08_02 backfill migration that reset already-created integrations.
 */
final class EmailSenderName
{
    /**
     * Names an auto-provisioned workspace can carry before its owner has
     * renamed it. `My Workspace` is the upstream OpnForm literal, kept for
     * rows created before the Hebrew default landed.
     *
     * @var list<string>
     */
    private const GENERIC_WORKSPACE_NAMES = [
        'סביבת העבודה שלי',
        'My Workspace',
    ];

    public static function forWorkspace(?Workspace $workspace): string
    {
        $name = trim((string) ($workspace?->name ?? ''));

        if ($name === '' || self::isGeneric($name)) {
            return (string) config('app.name');
        }

        return $name;
    }

    private static function isGeneric(string $name): bool
    {
        return in_array(trim($name), self::GENERIC_WORKSPACE_NAMES, true);
    }
}
