<?php

namespace App\Service;

use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;
use App\Service\Plans\NativeEntitlementChanges;
use Closure;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class WorkspaceInviteService
{
    public function registration(array $data, Closure $register): mixed
    {
        $workspaceIds = [];
        if (! empty($data['invite_token'])) {
            $workspaceIds[] = $this->invitation($data)->workspace_id;
        }

        return app(NativeEntitlementChanges::class)->run([], $workspaceIds, $register);
    }

    /**
     * Get workspace and role based on provided data
     *
     * @param array $data Must contain 'email' and optionally 'invite_token'
     * @return array [Workspace $workspace, string $role]
     * @throws HttpResponseException
     */
    public function getWorkspaceAndRole(array $data): array
    {
        if (!array_key_exists('invite_token', $data) || empty($data['invite_token'])) {
            return [
                Workspace::create([
                    'name' => 'סביבת העבודה שלי',
                    'icon' => '🧪',
                ]),
                User::ROLE_ADMIN
            ];
        }

        // Case-insensitive on purpose. Users are persisted with a lowercased
        // address but invite rows were historically written with whatever
        // capitalization the inviter typed, and Postgres compares
        // case-sensitively -- so matching literally would strand any invitee
        // whose casing differs on either side of the exchange, with a flat
        // "invite token invalid". Comparing on lower() covers the rows already
        // in the table as well as new ones, so no backfill is needed.
        $userInvite = $this->invitation($data);

        // Use transaction for consistency, atomic update handles race conditions
        return app(NativeEntitlementChanges::class)->run([], [$userInvite->workspace_id], function () use ($userInvite) {
            $workspace = Workspace::whereKey($userInvite->workspace_id)->lockForUpdate()->first();
            $current = UserInvite::whereKey($userInvite->id)->where('token', $userInvite->token)
                ->where('workspace_id', $userInvite->workspace_id)
                ->whereRaw('lower(email) = ?', [strtolower($userInvite->email)])->lockForUpdate()->first();
            if (!$workspace || !$current) {
                throw new HttpResponseException(
                    response()->json(['message' => __('messages.workspace_invite.token_invalid')], 400)
                );
            }
            $userInvite = $current;
            // Re-check expiration inside transaction (status check handled by atomic update)
            if ($userInvite->hasExpired()) {
                throw new HttpResponseException(
                    response()->json(['message' => __('messages.workspace_invite.token_expired')], 400)
                );
            }

            try {
                $userInvite->markAsAccepted();
            } catch (RuntimeException) {
                throw new HttpResponseException(
                    response()->json(['message' => __('messages.workspace_invite.already_processed')], 409)
                );
            }

            return [
                $workspace,
                $userInvite->role,
            ];
        });
    }

    private function invitation(array $data): UserInvite
    {
        $invitation = UserInvite::whereRaw('lower(email) = ?', [strtolower($data['email'])])
            ->where('token', $data['invite_token'])->first();
        if ($invitation === null) {
            throw new HttpResponseException(
                response()->json(['message' => __('messages.workspace_invite.token_invalid')], 400)
            );
        }

        return $invitation;
    }
}
