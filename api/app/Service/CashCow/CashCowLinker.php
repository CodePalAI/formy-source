<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowLinkRequest;
use App\Models\CashCow\CashCowStore;
use App\Models\User;
use App\Models\Workspace;
use App\Notifications\CashCow\CashCowStoreConnectedNotification;
use App\Notifications\CashCow\CashCowStoreDisconnectedNotification;
use App\Service\Audit\AuditLogger;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Throwable;

/**
 * Linking a CashCow store to a Formy workspace, and undoing it.
 *
 * The settings page cannot sign anyone in — it runs in CashCow's frame, where
 * Formy's cookies are blocked — so linking is split across two windows:
 *
 *   1. the page (store session) creates a request and opens
 *      `/cashcow/connect?state=…` in a popup;
 *   2. the popup, first-party on formy.co.il, signs the merchant in and asks a
 *      workspace admin to approve "this store → this workspace";
 *   3. the page learns the outcome from the popup's postMessage, or by
 *      polling the request.
 *
 * The state is the only thing tying the two windows together: random,
 * single-use, short-lived, and stored as a hash. The consent screen names the
 * store and its address, and every admin is emailed, so a link nobody meant
 * to make is visible and reversible.
 */
final class CashCowLinker
{
    public const STATE_LENGTH = 48;

    public static function make(): self
    {
        return new self();
    }

    /**
     * @return array{request: CashCowLinkRequest, state: string}
     */
    public function createRequest(CashCowStore $store): array
    {
        $state = Str::random(self::STATE_LENGTH);

        $request = DB::transaction(function () use ($store, $state): CashCowLinkRequest {
            CashCowLinkRequest::query()
                ->where('cashcow_store_id', $store->id)
                ->where('status', CashCowLinkRequest::STATUS_PENDING)
                ->update(['status' => CashCowLinkRequest::STATUS_CANCELLED]);

            return CashCowLinkRequest::create([
                'cashcow_store_id' => $store->id,
                'state_hash' => CashCowLinkRequest::hashState($state),
                'status' => CashCowLinkRequest::STATUS_PENDING,
                'expires_at' => now()->addSeconds(max(60, (int) config('cashcow.link_request_ttl_seconds', 900))),
            ]);
        });

        Log::info('cashcow.link.requested', ['store_id' => $store->id, 'request_id' => $request->id]);

        return ['request' => $request, 'state' => $state];
    }

    /** The request a state names, whatever its status, or null. */
    public function findByState(string $state): ?CashCowLinkRequest
    {
        if (strlen($state) !== self::STATE_LENGTH || preg_match('/[^A-Za-z0-9]/', $state) === 1) {
            return null;
        }

        $request = CashCowLinkRequest::query()
            ->with('store')
            ->where('state_hash', CashCowLinkRequest::hashState($state))
            ->first();

        return $request;
    }

    /**
     * @throws CashCowLinkException
     */
    public function approve(string $state, User $user, Workspace $workspace): CashCowStore
    {
        if (! $workspace->isAdminUser($user)) {
            throw new CashCowLinkException(CashCowLinkException::NOT_ADMIN);
        }

        $store = DB::transaction(function () use ($state, $user, $workspace): CashCowStore {
            $request = CashCowLinkRequest::query()
                ->where('state_hash', CashCowLinkRequest::hashState($state))
                ->lockForUpdate()
                ->first();

            if ($request === null) {
                throw new CashCowLinkException(CashCowLinkException::NOT_FOUND);
            }

            /** @var CashCowStore $store */
            $store = CashCowStore::query()->lockForUpdate()->findOrFail($request->cashcow_store_id);

            if ($request->status === CashCowLinkRequest::STATUS_APPROVED
                && (int) $request->workspace_id === (int) $workspace->id
                && (int) $store->workspace_id === (int) $workspace->id) {
                return $store;
            }

            if ($request->effectiveStatus() !== CashCowLinkRequest::STATUS_PENDING) {
                throw new CashCowLinkException(CashCowLinkException::EXPIRED);
            }

            if (! CashCowAvailability::availableFor($store)) {
                throw new CashCowLinkException(CashCowLinkException::UNAVAILABLE);
            }

            if ($store->isLinked() && (int) $store->workspace_id !== (int) $workspace->id) {
                throw new CashCowLinkException(CashCowLinkException::LINKED_ELSEWHERE);
            }

            $store->forceFill([
                'workspace_id' => $workspace->id,
                'linked_by' => $user->id,
                'linked_at' => now(),
                'status' => $store->status === CashCowStore::STATUS_DISCONNECTED
                    ? CashCowStore::STATUS_ACTIVE
                    : $store->status,
                'disconnected_at' => null,
                'disconnected_by' => null,
            ])->save();

            $request->forceFill([
                'status' => CashCowLinkRequest::STATUS_APPROVED,
                'approved_by' => $user->id,
                'workspace_id' => $workspace->id,
                'approved_at' => now(),
            ])->save();

            DB::afterCommit(fn () => $this->announceLinked($store->fresh(), $workspace, $user));

            return $store;
        });

        CashCowStorefrontConfig::forget((int) $store->cashcow_store_id);

        Log::info('cashcow.link.approved', [
            'store_id' => $store->id,
            'workspace_id' => $workspace->id,
            'user_id' => $user->id,
        ]);

        return $store;
    }

    public function cancel(CashCowLinkRequest $request): void
    {
        if ($request->status === CashCowLinkRequest::STATUS_PENDING) {
            $request->forceFill(['status' => CashCowLinkRequest::STATUS_CANCELLED])->save();
        }
    }

    /**
     * Unlinks the store and forgets its CashCow credential.
     *
     * Formy keeps no access to a store that is not connected: the account
     * token is wiped here, and the next time the merchant opens the app,
     * CashCow hands over a fresh one. Bumping the session version retires
     * every settings-page session minted before now.
     */
    public function disconnect(CashCowStore $store, ?User $by, string $via): CashCowStore
    {
        $workspaceId = $store->workspace_id;

        $store = DB::transaction(function () use ($store, $by): CashCowStore {
            /** @var CashCowStore $locked */
            $locked = CashCowStore::query()->lockForUpdate()->findOrFail($store->id);

            // A rule set up for one workspace must never fire for another the
            // store is linked to later: every rule waits, paused, for the
            // merchant to review it again.
            \App\Models\CashCow\CashCowAutomation::query()
                ->where('cashcow_store_id', $locked->id)
                ->where('status', \App\Models\CashCow\CashCowAutomation::STATUS_ACTIVE)
                ->update([
                    'status' => \App\Models\CashCow\CashCowAutomation::STATUS_PAUSED,
                    'pause_reason' => \App\Models\CashCow\CashCowAutomation::PAUSE_DISCONNECTED,
                    'paused_at' => now(),
                ]);

            $locked->forceFill([
                'workspace_id' => null,
                'linked_by' => null,
                'linked_at' => null,
                'status' => CashCowStore::STATUS_DISCONNECTED,
                'sms_attestation' => null,
                'account_token' => null,
                'account_token_fingerprint' => null,
                'account_refreshed_at' => null,
                'disconnected_at' => now(),
                'disconnected_by' => $by?->id,
                'session_version' => (int) $locked->session_version + 1,
            ])->save();

            CashCowLinkRequest::query()
                ->where('cashcow_store_id', $locked->id)
                ->where('status', CashCowLinkRequest::STATUS_PENDING)
                ->update(['status' => CashCowLinkRequest::STATUS_CANCELLED]);

            return $locked;
        });

        CashCowStorefrontConfig::forget((int) $store->cashcow_store_id);

        Log::info('cashcow.link.disconnected', [
            'store_id' => $store->id,
            'workspace_id' => $workspaceId,
            'via' => $via,
        ]);

        if ($workspaceId !== null) {
            $workspace = Workspace::query()->find($workspaceId);

            if ($workspace !== null) {
                $this->announceDisconnected($store, $workspace, $by, $via);
            }
        }

        return $store;
    }

    private function announceLinked(CashCowStore $store, Workspace $workspace, User $user): void
    {
        AuditLogger::record('cashcow.store.linked', [
            'actor' => $user,
            'category' => \App\Models\AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $store,
            'workspace_id' => $workspace->id,
            'summary' => sprintf('CashCow store %d linked', (int) $store->cashcow_store_id),
            'meta' => ['cashcow_store_id' => (int) $store->cashcow_store_id],
        ]);

        try {
            Notification::send(
                $workspace->owners()->get(),
                new CashCowStoreConnectedNotification($store, $workspace->name, $user->name),
            );
        } catch (Throwable $exception) {
            report($exception);
        }
    }

    private function announceDisconnected(CashCowStore $store, Workspace $workspace, ?User $by, string $via): void
    {
        AuditLogger::record('cashcow.store.disconnected', [
            'actor' => $by,
            'category' => \App\Models\AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $store,
            'workspace_id' => $workspace->id,
            'summary' => sprintf('CashCow store %d disconnected', (int) $store->cashcow_store_id),
            'meta' => ['cashcow_store_id' => (int) $store->cashcow_store_id, 'via' => $via],
        ]);

        try {
            Notification::send(
                $workspace->owners()->get(),
                new CashCowStoreDisconnectedNotification($store, $workspace->name, $by?->name, $via),
            );
        } catch (Throwable $exception) {
            report($exception);
        }
    }
}
