<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Jobs\Fireberry\FireberryWriteBackJob;
use App\Models\Fireberry\FireberryCredential;
use App\Models\Fireberry\FireberryHandoff;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryRefreshToken;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerEvent;
use App\Service\Audit\AuditLogger;
use App\Service\Fireberry\Auth\FireberryRefreshTokens;
use App\Service\Fireberry\Connector\FireberryApiException;
use App\Service\Fireberry\Connector\FireberryClient;
use App\Service\Fireberry\Send\FillLinkPresenter;
use App\Service\Partners\Connections\PartnerConnections;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The connection itself: background sync (the organization's API token),
 * who uses Formy here, activity across every card, timings, and
 * disconnecting the organization.
 */
class FireberryConnectionController extends Controller
{
    /**
     * Connect background sync. The token is verified against Fireberry,
     * checked to belong to this organization (it must see the person
     * connecting it), stored encrypted, and never returned.
     */
    public function storeToken(Request $request): JsonResponse
    {
        $identity = $this->manager($request);
        $connection = $this->connection($request);
        $data = $request->validate(['token' => ['required', 'string', 'min:20', 'max:100', 'regex:/^[A-Za-z0-9-]+$/']]);
        $client = new FireberryClient(trim($data['token']));

        try {
            $owner = $client->currentUser();
            $member = $owner !== null ? $client->findUser($identity->fireberry_user_id) : null;
        } catch (FireberryApiException $exception) {
            return $this->tokenError($exception->kind === FireberryApiException::UNAUTHORIZED ? 'token_invalid' : 'token_unreachable', 422);
        }

        if ($owner === null) {
            return $this->tokenError('token_invalid', 422);
        }

        if ($member === null) {
            return $this->tokenError('token_other_org', 422);
        }

        $credential = DB::transaction(function () use ($connection, $data, $owner, $identity) {
            $credential = FireberryCredential::query()->firstOrNew(['partner_connection_id' => $connection->id]);
            $credential->forceFill([
                'token' => trim($data['token']),
                'token_fingerprint' => FireberryCredential::fingerprint($data['token']),
                'owner_fireberry_user_id' => strtolower((string) ($owner['crmuserid'] ?? '')),
                'owner_name' => mb_substr((string) ($owner['fullname'] ?? ''), 0, 120),
                'connected_by_identity_id' => $identity->id,
                'credential_version' => (int) ($credential->credential_version ?? 0) + 1,
                'status' => FireberryCredential::STATUS_VALID,
                'verified_at' => now(),
                'last_error_at' => null,
                'last_error_code' => null,
                'revoked_at' => null,
            ])->save();

            return $credential;
        });

        PartnerConnections::make()->tokenConnected($connection);

        AuditLogger::record('fireberry.token.connected', [
            'actor' => $identity->user,
            'category' => \App\Models\AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $connection,
            'workspace_id' => $connection->workspace_id,
            'summary' => 'Fireberry background sync connected',
            'meta' => ['identity_id' => $identity->id, 'owner' => $credential->owner_name],
        ]);

        // Catch up on answers that waited for a card to be opened.
        FireberryReturn::query()->visibleTo($connection)
            ->awaitingWriteBack()
            ->limit(100)->pluck('id')
            ->each(fn ($id) => FireberryWriteBackJob::dispatch((int) $id));

        return response()->json(['background_sync' => $this->sync($connection)], 201);
    }

    public function destroyToken(Request $request): JsonResponse
    {
        $identity = $this->manager($request);
        $connection = $this->connection($request);

        FireberryCredential::query()->where('partner_connection_id', $connection->id)->update([
            'token' => null,
            'token_fingerprint' => null,
            'status' => FireberryCredential::STATUS_REVOKED,
            'revoked_at' => now(),
        ]);
        PartnerConnections::make()->tokenDisconnected($connection);

        AuditLogger::record('fireberry.token.disconnected', [
            'actor' => $identity->user,
            'category' => \App\Models\AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $connection,
            'workspace_id' => $connection->workspace_id,
            'summary' => 'Fireberry background sync disconnected',
            'meta' => ['identity_id' => $identity->id],
        ]);

        return response()->json(['background_sync' => $this->sync($connection)]);
    }

    public function members(Request $request): JsonResponse
    {
        $this->manager($request);

        return response()->json([
            'members' => FireberryIdentity::query()
                ->where('partner_connection_id', $this->connection($request)->id)
                ->orderByRaw("case status when 'pending_approval' then 0 when 'active' then 1 else 2 end")
                ->orderBy('full_name')
                ->get()
                ->map(fn (FireberryIdentity $member) => [
                    'id' => (int) $member->id,
                    'name' => $member->displayName(),
                    'email' => (string) $member->email,
                    'role' => (string) $member->role,
                    'status' => (string) $member->status,
                    'last_seen_at' => $member->last_seen_at?->toIso8601String(),
                ]),
        ]);
    }

    public function approveMember(Request $request, int $member): JsonResponse
    {
        $owner = $this->owner($request);
        $model = $this->member($request, $member);

        $model->forceFill([
            'status' => FireberryIdentity::STATUS_ACTIVE,
            'approved_at' => now(),
            'approved_by_identity_id' => $owner->id,
            'revoked_at' => null,
        ])->save();

        return response()->json(['status' => $model->status]);
    }

    public function revokeMember(Request $request, int $member): JsonResponse
    {
        $owner = $this->owner($request);
        $model = $this->member($request, $member);
        abort_if((int) $model->id === (int) $owner->id, 422);

        $model->forceFill([
            'status' => FireberryIdentity::STATUS_REVOKED,
            'revoked_at' => now(),
            'session_version' => (int) $model->session_version + 1,
        ])->save();
        FireberryRefreshTokens::make()->revokeIdentity($model);

        return response()->json(['status' => $model->status]);
    }

    /** Every request sent from this organization, newest first, for the Formy page. */
    public function activity(Request $request): JsonResponse
    {
        $data = $request->validate([
            'status' => ['nullable', 'string', 'in:waiting,completed,needs_attention,cancelled'],
            'template_id' => ['nullable', 'integer'],
            'page' => ['nullable', 'integer', 'min:1', 'max:200'],
        ]);
        $connection = $this->connection($request);

        $query = FillLink::query()->with('form:id,title')
            ->where('partner_connection_id', $connection->id)
            ->where('workspace_id', $connection->workspace_id)
            ->where('external_partner', PartnerConnection::PARTNER_FIREBERRY)
            ->orderByDesc('created_at');

        match ($data['status'] ?? null) {
            'waiting' => $query->whereIn('status', [FillLink::STATUS_CREATED, FillLink::STATUS_SENT, FillLink::STATUS_OPENED])->where('expires_at', '>', now()),
            'completed' => $query->where('status', FillLink::STATUS_COMPLETED),
            'cancelled' => $query->whereIn('status', [FillLink::STATUS_CANCELLED, FillLink::STATUS_EXPIRED]),
            'needs_attention' => $query->whereIn('id', FireberryReturn::query()->needingAttention($connection)->select('fill_link_id')),
            default => null,
        };

        if (isset($data['template_id'])) {
            $query->where('external_ref->template_id', (int) $data['template_id']);
        }

        $page = $query->paginate(25, ['*'], 'page', (int) ($data['page'] ?? 1));
        $returns = FireberryReturn::query()->whereIn('fill_link_id', collect($page->items())->pluck('id'))->get()->keyBy('fill_link_id');

        return response()->json([
            'requests' => collect($page->items())->map(fn (FillLink $link) => FillLinkPresenter::present($link, $returns->get($link->id)))->values(),
            'page' => $page->currentPage(),
            'has_more' => $page->hasMorePages(),
            'total' => $page->total(),
        ])->header('Cache-Control', 'no-store');
    }

    /** Timings from a signed-in component (time to first preview, to account). */
    public function event(Request $request): JsonResponse
    {
        $data = $request->validate([
            'event' => ['required', 'string', 'in:' . implode(',', PartnerEvent::EVENTS)],
            'component' => ['required', 'string', 'in:side,record,global'],
            'value_ms' => ['nullable', 'integer', 'min:0', 'max:600000'],
        ]);

        PartnerConnections::make()->event(
            PartnerConnection::PARTNER_FIREBERRY,
            $this->connection($request),
            null,
            $data['event'],
            $data['component'],
            $data['value_ms'] ?? null,
        );

        return response()->json(['recorded' => true], 202);
    }

    /**
     * Disconnect the organization from this workspace. Everyone's access
     * ends: every person's Fireberry identity, with its sessions, sign-in
     * cookies and pending hand-offs, is removed, so a reconnection, to this
     * workspace or another, starts with nobody signed in and nobody holding
     * an earlier role. The token is forgotten and the template list cleared.
     * The forms and every answer stay in the workspace, and only a connection
     * to that workspace sees them again (FireberryReturn::visibleTo).
     */
    public function disconnect(Request $request): JsonResponse
    {
        $owner = $this->owner($request);
        $connection = $this->connection($request);
        $removed = 0;

        DB::transaction(function () use ($connection, &$removed) {
            // The connection row first, as every sign-in locks it
            // (FireberryConnectService::complete): a join racing this
            // disconnect waits for it, or it for the join, never both for
            // each other, and no identity made by a join survives the delete.
            PartnerConnection::query()->lockForUpdate()->findOrFail($connection->id);

            FireberryCredential::query()->where('partner_connection_id', $connection->id)->update([
                'token' => null, 'token_fingerprint' => null,
                'status' => FireberryCredential::STATUS_REVOKED, 'revoked_at' => now(),
            ]);
            FireberryTemplate::query()->where('partner_connection_id', $connection->id)->delete();
            $identities = FireberryIdentity::query()->where('partner_connection_id', $connection->id)->select('id');
            FireberryRefreshToken::query()->whereIn('fireberry_identity_id', $identities)->delete();
            FireberryHandoff::query()->whereIn('fireberry_identity_id', $identities)->delete();
            $removed = FireberryIdentity::query()->where('partner_connection_id', $connection->id)->delete();
            $meta = (array) ($connection->meta ?? []);
            $meta['previous_workspace_id'] = $connection->workspace_id;
            unset($meta['starters_created']);

            PartnerConnection::query()->whereKey($connection->id)->update([
                'status' => PartnerConnection::STATUS_DISCONNECTED,
                'disconnected_at' => now(),
                'workspace_id' => null,
                'owner_user_id' => null,
                'session_version' => DB::raw('session_version + 1'),
                'meta' => json_encode($meta),
            ]);
        });

        AuditLogger::record('fireberry.connection.disconnected', [
            'actor' => $owner->user,
            'category' => \App\Models\AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $connection,
            'workspace_id' => $connection->workspace_id,
            'summary' => 'Fireberry organization disconnected',
            'meta' => ['identity_id' => $owner->id, 'identities_removed' => $removed],
        ]);

        return response()->json(['status' => PartnerConnection::STATUS_DISCONNECTED])
            ->withCookie(FireberryRefreshTokens::make()->forgetCookie());
    }

    private function sync(PartnerConnection $connection): array
    {
        $credential = FireberryCredential::query()->where('partner_connection_id', $connection->id)->first();

        return [
            'connected' => $credential?->isUsable() ?? false,
            'status' => $credential?->status ?? 'none',
            'owner_name' => $credential?->owner_name,
            'verified_at' => $credential?->verified_at?->toIso8601String(),
            'last_used_at' => $credential?->last_used_at?->toIso8601String(),
            'last_error_code' => $credential?->last_error_code,
        ];
    }

    private function tokenError(string $code, int $status): JsonResponse
    {
        return response()->json(['message' => trans('fireberry.errors.' . $code), 'code' => 'fireberry.' . $code], $status);
    }

    private function member(Request $request, int $id): FireberryIdentity
    {
        $model = FireberryIdentity::query()->where('partner_connection_id', $this->connection($request)->id)->find($id);
        abort_if($model === null, 404);

        return $model;
    }

    private function manager(Request $request): FireberryIdentity
    {
        /** @var FireberryIdentity $identity */
        $identity = $request->attributes->get('fireberry_identity');
        abort_unless($identity->canManage(), 403, trans('fireberry.errors.manage_only'));

        return $identity;
    }

    private function owner(Request $request): FireberryIdentity
    {
        /** @var FireberryIdentity $identity */
        $identity = $request->attributes->get('fireberry_identity');
        abort_unless($identity->isOwner(), 403, trans('fireberry.errors.owner_only'));

        return $identity;
    }

    private function connection(Request $request): PartnerConnection
    {
        return $request->attributes->get('fireberry_connection');
    }
}
