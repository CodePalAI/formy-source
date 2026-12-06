<?php

namespace App\Service\Fireberry\Connect;

use App\Models\Fireberry\FireberryConnectAttempt;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Auth\AccountClaimConflict;
use App\Service\Auth\UnverifiedAccountClaim;
use App\Service\Fireberry\Auth\FireberryCodes;
use App\Service\Fireberry\Auth\FireberryRefreshTokens;
use App\Service\Fireberry\Connector\FireberryMembership;
use App\Service\Fireberry\FireberryAvailability;
use App\Service\Partners\Connections\PartnerConnections;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use SensitiveParameter;

/**
 * Signing a Fireberry user in to Formy, and connecting their organization.
 *
 * Nothing Fireberry says about its user is trusted: the organization id,
 * user id, name and email arrive from the component unsigned. Two proofs are
 * accepted instead:
 *
 *  - a code mailed to the email the CRM shows for the user (new accounts,
 *    unverified accounts, and verified accounts without two-step
 *    verification or a staff role);
 *  - approval in a first-party popup on formy.co.il by a signed-in Formy
 *    user, which is also the only way in for staff and for verified
 *    accounts with 2FA.
 *
 * An email match alone never links to an existing account. A code that
 * proves the address of an existing account whose address was never
 * verified claims it for its owner first (UnverifiedAccountClaim), as an
 * OAuth sign-in does: whoever registered the address loses every way in,
 * 2FA included. While a claim's review is pending, a first connection gets
 * a workspace of its own rather than one the claim left others in.
 */
final class FireberryConnectService
{
    public function __construct(
        private readonly PartnerConnections $connections,
        private readonly FireberryProvisioner $provisioner,
        private readonly FireberryCodes $codes,
        private readonly FireberryMembership $membership,
    ) {
    }

    /**
     * @param array{org_id:string, user_id:string, full_name:?string, email:?string} $claim
     * @return array{attempt: FireberryConnectAttempt, resend_after: int, expires_in: int}
     *
     * @throws FireberryConnectException|\App\Service\Fireberry\Auth\FireberryCodeException
     */
    public function startCode(array $claim): array
    {
        $this->assertAvailable($claim['org_id']);

        if (! is_string($claim['email'] ?? null) || ! filter_var($claim['email'], FILTER_VALIDATE_EMAIL)) {
            throw new FireberryConnectException(FireberryConnectException::INVALID_IDENTITY);
        }

        $this->connections->seen(PartnerConnection::PARTNER_FIREBERRY, $claim['org_id']);

        $attempt = FireberryConnectAttempt::query()->create([
            'method' => FireberryConnectAttempt::METHOD_CODE,
            'fireberry_org_id' => PartnerConnection::normalizeOrgId($claim['org_id']),
            'fireberry_user_id' => FireberryIdentity::normalizeUserId($claim['user_id']),
            'email' => strtolower(trim($claim['email'])),
            'full_name' => $this->name($claim['full_name'] ?? null),
            'status' => FireberryConnectAttempt::STATUS_PENDING,
            'expires_at' => now()->addSeconds((int) config('fireberry.code.ttl_seconds', 900)),
        ]);

        try {
            $sent = $this->codes->send($attempt->id, $attempt->email, $attempt->full_name);
        } catch (\Throwable $exception) {
            $attempt->forceFill(['status' => FireberryConnectAttempt::STATUS_CANCELLED])->save();
            throw $exception;
        }

        return ['attempt' => $attempt, 'resend_after' => $sent['resend_after'], 'expires_in' => $sent['expires_in']];
    }

    /** @return array{resend_after:int, expires_in:int} */
    public function resendCode(string $attemptId): array
    {
        $attempt = $this->pendingAttempt($attemptId, FireberryConnectAttempt::METHOD_CODE);
        $this->assertAvailable($attempt->fireberry_org_id);
        $attempt->forceFill(['expires_at' => now()->addSeconds((int) config('fireberry.code.ttl_seconds', 900))])->save();

        return $this->codes->send($attempt->id, (string) $attempt->email, $attempt->full_name);
    }

    public function verifyCode(string $attemptId, #[SensitiveParameter] string $code, ?int $workspaceId = null): ConnectOutcome
    {
        $attempt = $this->pendingAttempt($attemptId, FireberryConnectAttempt::METHOD_CODE);
        $this->assertAvailable($attempt->fireberry_org_id);

        $this->codes->confirm($attempt->id, (string) $attempt->email, $code);

        $attempt->forceFill(['status' => FireberryConnectAttempt::STATUS_APPROVED, 'approved_at' => now()])->save();

        return $this->complete($attempt, (string) $attempt->email, null, $workspaceId);
    }

    /** Finish a code sign-in after the person picked one of several workspaces. */
    public function finish(string $attemptId, #[SensitiveParameter] string $finishToken, int $workspaceId): ConnectOutcome
    {
        $attempt = FireberryConnectAttempt::query()->find($attemptId);

        if ($attempt === null || $attempt->effectiveStatus() !== FireberryConnectAttempt::STATUS_APPROVED
            || $attempt->method !== FireberryConnectAttempt::METHOD_CODE
            || $attempt->state_hash === null
            || ! hash_equals($attempt->state_hash, FireberryConnectAttempt::hashState($finishToken))) {
            throw new FireberryConnectException(FireberryConnectException::ATTEMPT_NOT_FOUND, 410);
        }

        return $this->complete($attempt, (string) $attempt->email, null, $workspaceId);
    }

    /**
     * @param array{org_id:string, user_id:string, full_name:?string, email:?string} $claim
     * @return array{attempt: FireberryConnectAttempt, state: string}
     */
    public function startPopup(array $claim, string $openerOrigin): array
    {
        $this->assertAvailable($claim['org_id']);

        if (! FireberryAvailability::originAllowed($openerOrigin)) {
            throw new FireberryConnectException(FireberryConnectException::INVALID_IDENTITY);
        }

        $this->connections->seen(PartnerConnection::PARTNER_FIREBERRY, $claim['org_id']);
        $state = Str::random(FireberryConnectAttempt::STATE_LENGTH);

        $attempt = FireberryConnectAttempt::query()->create([
            'method' => FireberryConnectAttempt::METHOD_POPUP,
            'state_hash' => FireberryConnectAttempt::hashState($state),
            'fireberry_org_id' => PartnerConnection::normalizeOrgId($claim['org_id']),
            'fireberry_user_id' => FireberryIdentity::normalizeUserId($claim['user_id']),
            'email' => is_string($claim['email'] ?? null) ? strtolower(trim($claim['email'])) : null,
            'full_name' => $this->name($claim['full_name'] ?? null),
            'opener_origin' => rtrim(strtolower($openerOrigin), '/'),
            'status' => FireberryConnectAttempt::STATUS_PENDING,
            'expires_at' => now()->addSeconds((int) config('fireberry.popup.ttl_seconds', 900)),
        ]);

        return ['attempt' => $attempt, 'state' => $state];
    }

    public function findByState(string $state): ?FireberryConnectAttempt
    {
        if (strlen($state) !== FireberryConnectAttempt::STATE_LENGTH || preg_match('/[^A-Za-z0-9]/', $state) === 1) {
            return null;
        }

        return FireberryConnectAttempt::query()
            ->where('method', FireberryConnectAttempt::METHOD_POPUP)
            ->where('state_hash', FireberryConnectAttempt::hashState($state))
            ->first();
    }

    /**
     * The signed-in Formy user approves "this Fireberry user → this workspace".
     *
     * The approval answers with a one-time exchange code that the popup hands
     * only to the window that opened it (postMessage to the recorded
     * component origin). The state alone never completes the exchange, so an
     * approval obtained outside a real Fireberry popup is worth nothing.
     *
     * @return array{attempt: FireberryConnectAttempt, exchange_code: string}
     */
    public function approvePopup(string $state, User $user, Workspace $workspace): array
    {
        if (! $workspace->isAdminUser($user)) {
            throw new FireberryConnectException(FireberryConnectException::NOT_WORKSPACE_ADMIN, 403);
        }

        if ($user->email_verified_at === null) {
            throw new FireberryConnectException(FireberryConnectException::INVALID_IDENTITY, 403);
        }

        return DB::transaction(function () use ($state, $user, $workspace) {
            $attempt = FireberryConnectAttempt::query()
                ->where('state_hash', FireberryConnectAttempt::hashState($state))
                ->lockForUpdate()
                ->first();

            if ($attempt === null || $attempt->effectiveStatus() !== FireberryConnectAttempt::STATUS_PENDING) {
                throw new FireberryConnectException(FireberryConnectException::ATTEMPT_NOT_FOUND, 410);
            }

            $this->assertAvailable($attempt->fireberry_org_id);

            $connection = $this->connections->find(PartnerConnection::PARTNER_FIREBERRY, $attempt->fireberry_org_id);

            if ($connection?->isConnected() && (int) $connection->workspace_id !== (int) $workspace->id) {
                throw new FireberryConnectException(FireberryConnectException::CONNECTED_ELSEWHERE, 409);
            }

            $code = Str::random(FireberryConnectAttempt::STATE_LENGTH);
            $attempt->forceFill([
                'status' => FireberryConnectAttempt::STATUS_APPROVED,
                'approved_by' => $user->id,
                'workspace_id' => $workspace->id,
                'approved_at' => now(),
                'exchange_hash' => FireberryConnectAttempt::hashState($code),
            ])->save();

            Log::info('fireberry.connect.popup_approved', ['attempt' => $attempt->id, 'user_id' => $user->id]);

            return ['attempt' => $attempt, 'exchange_code' => $code];
        });
    }

    /**
     * The component trades an approved popup request for a session, with the
     * state it kept and the exchange code the popup posted to it.
     */
    public function exchangePopup(
        string $attemptId,
        #[SensitiveParameter] string $state,
        #[SensitiveParameter] ?string $exchangeCode = null,
    ): ConnectOutcome|string {
        $attempt = Str::isUuid($attemptId) ? FireberryConnectAttempt::query()->find($attemptId) : null;

        if ($attempt === null || $attempt->method !== FireberryConnectAttempt::METHOD_POPUP
            || ! hash_equals((string) $attempt->state_hash, FireberryConnectAttempt::hashState($state))) {
            throw new FireberryConnectException(FireberryConnectException::ATTEMPT_NOT_FOUND, 410);
        }

        $status = $attempt->effectiveStatus();

        if ($status === FireberryConnectAttempt::STATUS_PENDING) {
            return FireberryConnectAttempt::STATUS_PENDING;
        }

        if ($status !== FireberryConnectAttempt::STATUS_APPROVED || $attempt->approved_by === null
            || $exchangeCode === null || $attempt->exchange_hash === null
            || ! hash_equals((string) $attempt->exchange_hash, FireberryConnectAttempt::hashState($exchangeCode))) {
            throw new FireberryConnectException(FireberryConnectException::ATTEMPT_NOT_FOUND, 410);
        }

        $approver = User::query()->findOrFail($attempt->approved_by);

        return $this->complete($attempt, (string) $approver->email, $approver, $attempt->workspace_id);
    }

    public function cancelPopup(string $attemptId, #[SensitiveParameter] string $state): void
    {
        FireberryConnectAttempt::query()->whereKey($attemptId)
            ->where('state_hash', FireberryConnectAttempt::hashState($state))
            ->where('status', FireberryConnectAttempt::STATUS_PENDING)
            ->update(['status' => FireberryConnectAttempt::STATUS_CANCELLED]);
    }

    /**
     * The shared ending of every proof.
     *
     * @param ?User $formyUser set when a signed-in Formy user approved (popup)
     */
    private function complete(FireberryConnectAttempt $attempt, string $provenEmail, ?User $formyUser, ?int $workspaceId): ConnectOutcome
    {
        // Every way in ends here (a code, a workspace picked after it, an
        // approved popup), so none of them connects while Fireberry is off,
        // paused or closed to this organization.
        $this->assertAvailable($attempt->fireberry_org_id);
        $connection = $this->connections->seen(PartnerConnection::PARTNER_FIREBERRY, $attempt->fireberry_org_id);

        // Verifying an account, giving it a workspace and creating its
        // starter forms are entitlement writes, so the whole step is one
        // native entitlement frame (never a plain transaction around one,
        // which writer generation 1 refuses). The account the proof names is
        // its root; a new account joins it when it is created. An account
        // that appears for the address after the lookup takes another round.
        $outcome = null;
        for ($round = 0; $outcome === null; $round++) {
            if ($round === 3) {
                throw new FireberryConnectException(FireberryConnectException::UNAVAILABLE, 503);
            }
            $known = $formyUser ?? $this->accountFor($provenEmail);
            $outcome = app(NativeEntitlementChanges::class)->run(
                $known === null ? [] : [(int) $known->id],
                [],
                function () use ($attempt, $provenEmail, $formyUser, $workspaceId, $connection, $known): ?ConnectOutcome {
                    if ($formyUser === null && $this->accountFor($provenEmail)?->id !== $known?->id) {
                        return null;
                    }

                    /** @var PartnerConnection $connection */
                    $connection = PartnerConnection::query()->lockForUpdate()->findOrFail($connection->id);

                    if ($connection->isConnected()) {
                        return $this->join($connection, $attempt, $provenEmail, $formyUser);
                    }

                    return $this->connect($connection, $attempt, $provenEmail, $formyUser, $workspaceId);
                },
            );
        }

        if ($outcome->status !== ConnectOutcome::CHOOSE_WORKSPACE) {
            FireberryConnectAttempt::query()->whereKey($attempt->id)
                ->update(['status' => FireberryConnectAttempt::STATUS_CONSUMED, 'state_hash' => null]);
        }

        return $outcome;
    }

    /** First connection of this organization: an owner and a workspace. */
    private function connect(
        PartnerConnection $connection,
        FireberryConnectAttempt $attempt,
        string $provenEmail,
        ?User $formyUser,
        ?int $workspaceId,
    ): ConnectOutcome {
        $user = $formyUser ?? $this->accountFor($provenEmail);
        $createdAccount = false;

        if ($user !== null && $formyUser === null) {
            $this->assertCodeMayLink($user);
        }

        if ($user !== null && $user->is_blocked) {
            throw new FireberryConnectException(FireberryConnectException::BLOCKED_ACCOUNT, 403);
        }

        if ($user === null) {
            $user = $this->provisioner->createAccount((string) ($attempt->full_name ?? ''), $provenEmail);
            $workspace = $user->workspaces->first();
            $createdAccount = true;
        } else {
            if ($formyUser === null) {
                $user = $this->claimIfUnverified($user, $provenEmail);
            }

            $workspace = $this->pickWorkspace($user, $workspaceId);

            if (is_array($workspace)) {
                $finishToken = Str::random(FireberryConnectAttempt::STATE_LENGTH);
                $attempt->forceFill(['state_hash' => FireberryConnectAttempt::hashState($finishToken)])->save();

                return new ConnectOutcome(
                    ConnectOutcome::CHOOSE_WORKSPACE,
                    workspaces: $workspace,
                    finishToken: $finishToken,
                    attemptId: $attempt->id,
                );
            }
        }

        $connection = $this->connections->verify(
            $connection, $workspace, $user, $attempt->fireberry_user_id, $attempt->full_name,
        );

        $identity = $this->upsertIdentity($connection, $attempt, $provenEmail, FireberryIdentity::ROLE_OWNER,
            FireberryIdentity::STATUS_ACTIVE, $user);

        $this->provisioner->ensureStarterTemplates($connection, $user, $workspace);

        DB::afterCommit(fn () => AuditLogger::record('fireberry.connection.linked', [
            'actor' => $user,
            'category' => \App\Models\AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $connection,
            'workspace_id' => $workspace->id,
            'summary' => 'Fireberry organization connected',
            'meta' => ['fireberry_org_id' => $connection->external_org_id, 'created_account' => $createdAccount],
        ]));

        return new ConnectOutcome(ConnectOutcome::CONNECTED, $identity, $connection, $createdAccount);
    }

    /** Someone joins an organization that is already connected. */
    private function join(
        PartnerConnection $connection,
        FireberryConnectAttempt $attempt,
        string $provenEmail,
        ?User $formyUser,
    ): ConnectOutcome {
        $existing = FireberryIdentity::query()
            ->where('partner_connection_id', $connection->id)
            ->where('fireberry_user_id', $attempt->fireberry_user_id)
            ->first();

        if ($existing?->status === FireberryIdentity::STATUS_REVOKED) {
            throw new FireberryConnectException(FireberryConnectException::ACCESS_REVOKED, 403);
        }

        // The Fireberry user id is only a claim. An identity that already
        // exists is reused only by the person who proved its address, or one
        // the organization's token says owns that Fireberry user; anyone else
        // proving another address never inherits its role, approval or
        // linked Formy account.
        if ($existing !== null && $formyUser === null
            && ! hash_equals(strtolower((string) $existing->email), strtolower($provenEmail))
            && ! $this->membership->verified($connection, $attempt->fireberry_user_id, $provenEmail)) {
            throw new FireberryConnectException(FireberryConnectException::INVALID_IDENTITY, 403);
        }

        $workspace = $connection->workspace;
        $member = $formyUser ?? $this->accountFor($provenEmail);

        if ($member !== null && $formyUser === null && ! $workspace?->users()->whereKey($member->id)->exists()) {
            $member = null;
        }

        // The same rule as a first connection: accounts with two-factor
        // verification, and staff, link only through the Formy window.
        if ($member !== null && $formyUser === null) {
            $this->assertCodeMayLink($member);
            $member = $this->claimIfUnverified($member, $provenEmail);
        }

        if ($formyUser !== null && ! $workspace?->users()->whereKey($formyUser->id)->exists()) {
            throw new FireberryConnectException(FireberryConnectException::CONNECTED_ELSEWHERE, 409);
        }

        // A guest of the workspace (read-only) only sends: managing templates,
        // mapping and the organization's token is for its admins and users.
        $guest = $member !== null && $workspace?->users()->whereKey($member->id)->first()?->pivot?->role === User::ROLE_READONLY;

        if ($member !== null && ! $guest) {
            $role = (int) $connection->owner_user_id === (int) $member->id
                ? FireberryIdentity::ROLE_OWNER
                : FireberryIdentity::ROLE_EDITOR;
            $status = FireberryIdentity::STATUS_ACTIVE;
        } elseif ($member !== null) {
            $role = FireberryIdentity::ROLE_SENDER;
            $status = FireberryIdentity::STATUS_ACTIVE;
        } else {
            // Owner and editor come from membership of the connected
            // workspace, checked just above, never from an earlier role: a
            // person who left the workspace sends, and nothing more.
            $role = FireberryIdentity::ROLE_SENDER;
            $status = ($existing?->status === FireberryIdentity::STATUS_ACTIVE
                || $this->membership->verified($connection, $attempt->fireberry_user_id, $provenEmail))
                ? FireberryIdentity::STATUS_ACTIVE
                : FireberryIdentity::STATUS_PENDING;
        }

        $identity = $this->upsertIdentity($connection, $attempt, $provenEmail, $role, $status, $member);

        return new ConnectOutcome(
            $status === FireberryIdentity::STATUS_ACTIVE ? ConnectOutcome::CONNECTED : ConnectOutcome::PENDING_APPROVAL,
            $identity,
            $connection,
        );
    }

    private function upsertIdentity(
        PartnerConnection $connection,
        FireberryConnectAttempt $attempt,
        string $email,
        string $role,
        string $status,
        ?User $user,
    ): FireberryIdentity {
        $identity = FireberryIdentity::query()->firstOrNew([
            'partner_connection_id' => $connection->id,
            'fireberry_user_id' => $attempt->fireberry_user_id,
        ]);

        // A different address is a different person: nothing of the previous
        // one carries over (no linked account, no earlier approval), and any
        // session it had ends.
        $emailChanged = $identity->exists
            && ! hash_equals(strtolower((string) $identity->email), strtolower($email));

        $identity->forceFill([
            'email' => strtolower($email),
            'full_name' => $attempt->full_name ?? $identity->full_name,
            'role' => $role,
            'status' => $status,
            'user_id' => $user?->id ?? ($emailChanged ? null : $identity->user_id),
            'verified_at' => now(),
            'approved_at' => $status === FireberryIdentity::STATUS_ACTIVE
                ? (! $emailChanged && $identity->approved_at ? $identity->approved_at : now())
                : null,
            'last_seen_at' => now(),
            'session_version' => $emailChanged
                ? (int) ($identity->session_version ?? 1) + 1
                : ($identity->session_version ?? 1),
        ])->save();

        if ($emailChanged) {
            FireberryRefreshTokens::make()->revokeIdentity($identity);
        }

        $identity->setRelation('connection', $connection);

        return $identity;
    }

    /**
     * @return Workspace|list<array{id:int,name:string,icon:?string}> a workspace, or the choices
     */
    private function pickWorkspace(User $user, ?int $workspaceId): Workspace|array
    {
        // A claim that left other people's access in place (members, or
        // connections that send data out) waits for the owner's review. Until
        // then the organization gets a workspace of its own: a member kept
        // there may be the registrant's second account, and the CRM link,
        // its records and starter forms would land where they can read them.
        if ($user->claim_review_pending_at !== null) {
            return $this->provisioner->createWorkspace($user);
        }

        $workspaces = $this->provisioner->adminWorkspaces($user);

        if ($workspaceId !== null) {
            $chosen = $workspaces->firstWhere('id', $workspaceId);

            if ($chosen === null) {
                throw new FireberryConnectException(FireberryConnectException::NOT_WORKSPACE_ADMIN, 403);
            }

            return $chosen;
        }

        if ($workspaces->isEmpty()) {
            return $this->provisioner->createWorkspace($user);
        }

        if ($workspaces->count() === 1) {
            return $workspaces->first();
        }

        return $workspaces->map(fn (Workspace $w) => ['id' => (int) $w->id, 'name' => (string) $w->name, 'icon' => $w->icon])
            ->values()->all();
    }

    private function accountFor(string $email): ?User
    {
        return User::query()->where('email', strtolower($email))->first();
    }

    /**
     * The code just proved this address. An account that holds it unverified
     * may belong to whoever registered someone else's address and waited for
     * its owner to arrive, so it is claimed for the owner before anything is
     * linked to it: the claim ends the password, open sessions, tokens, MCP
     * connections, 2FA and other sign-in identities, and emails the owner.
     * Marking it verified alone would hand the owner an account the
     * registrant can still read.
     */
    private function claimIfUnverified(User $user, string $provenEmail): User
    {
        if ($user->email_verified_at !== null) {
            return $user;
        }

        try {
            return app(UnverifiedAccountClaim::class)->claim(
                $user,
                $provenEmail,
                'fireberry_code',
                'Fireberry',
                'Fireberry code sign-in claimed an account whose address was unverified',
            );
        } catch (AccountClaimConflict) {
            throw new FireberryConnectException(FireberryConnectException::INVALID_IDENTITY, 409);
        }
    }

    /**
     * Staff, and accounts that verified their address and turned on 2FA,
     * link only through the Formy window, where they sign in with it.
     *
     * An unverified account with 2FA is the exception: the code proves the
     * address, and its 2FA may be whoever registered someone else's address
     * and enrolled to keep the owner out (the popup refuses an unverified
     * approver, so the owner had no way in). The claim that follows turns
     * that 2FA off.
     */
    private function assertCodeMayLink(User $user): void
    {
        if ($user->admin || $user->moderator) {
            throw new FireberryConnectException(FireberryConnectException::STAFF_POPUP_REQUIRED, 403);
        }

        if ($user->email_verified_at !== null
            && method_exists($user, 'hasTwoFactorEnabled') && $user->hasTwoFactorEnabled()) {
            throw new FireberryConnectException(FireberryConnectException::POPUP_REQUIRED, 403);
        }
    }

    private function pendingAttempt(string $attemptId, string $method): FireberryConnectAttempt
    {
        $attempt = Str::isUuid($attemptId) ? FireberryConnectAttempt::query()->find($attemptId) : null;

        if ($attempt === null || $attempt->method !== $method
            || $attempt->effectiveStatus() !== FireberryConnectAttempt::STATUS_PENDING) {
            throw new FireberryConnectException(FireberryConnectException::ATTEMPT_NOT_FOUND, 410);
        }

        return $attempt;
    }

    private function assertAvailable(string $orgId): void
    {
        if (! FireberryAvailability::enabled()) {
            throw new FireberryConnectException(FireberryConnectException::UNAVAILABLE, 503);
        }

        if (! FireberryAvailability::orgAllowed($orgId)) {
            throw new FireberryConnectException(FireberryConnectException::ORG_NOT_ALLOWED, 403);
        }
    }

    private function name(?string $name): ?string
    {
        $name = trim((string) $name);

        return $name === '' ? null : mb_substr($name, 0, 120);
    }
}
