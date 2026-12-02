<?php

namespace App\Service\Morning\Partner;

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\MorningTokenProvider;
use Illuminate\Support\Carbon;

/**
 * Starts, re-sends and cancels requests for a Morning user's approval.
 *
 * A request is a row first and a call to Morning second, so the callback URL
 * Morning receives already resolves to something. Each request carries its
 * own random token in the URL path; several can be pending for the same
 * email at once (a re-send makes a new one), and any of their approvals
 * completes the connection — see MorningPartnerCallbackHandler.
 */
class MorningPartnerConnector
{
    public const CALLBACK_PATH = 'morning/partner/callback';

    /**
     * Asking again within this window returns the request already sent: a
     * second click, or "send again" pressed while Morning's first email is
     * still on its way or in a spam folder. Every request spends one of the
     * day's partner requests at Morning, which all customers share, and makes
     * Morning send the owner a second, identical email. Overridden by
     * `morning.partner.reask_after_minutes`.
     */
    private const REASK_AFTER_MINUTES = 10;

    /**
     * How long a removal at Morning in flight holds back new requests for the
     * same Morning user: the removal job's whole retry schedule. The job
     * checks again for a live connection right before it calls Morning, so
     * past this a stuck removal no longer blocks anyone.
     */
    private const DISCONNECT_HOLD_MINUTES = 60;

    public function __construct(
        private readonly MorningPartnerClient $client,
    ) {
    }

    public function request(
        Workspace $workspace,
        User $user,
        string $email,
        string $environment,
        ?MorningConnection $reconnect = null,
    ): MorningPartnerRequestResult {
        $email = MorningPartnerConnectionAttempt::normalizeEmail($email);

        $recent = MorningPartnerConnectionAttempt::query()
            ->where('workspace_id', $workspace->id)
            ->where('environment', $environment)
            ->where('email', $email)
            // A reconnect is told apart from a new connection: the approval
            // must land on a request that knows which connection it renews.
            ->where('reconnect_connection_id', $reconnect?->id)
            ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
            ->whereNotNull('request_sent_at')
            // A request whose delivery Morning never confirmed is no reason
            // to skip asking again.
            ->whereNull('last_error_code')
            ->where('created_at', '>=', now()->subMinutes($this->reaskAfterMinutes()))
            ->latest('id')
            ->first();

        if ($recent !== null) {
            return new MorningPartnerRequestResult(MorningPartnerRequestOutcome::SENT, $recent, reused: true);
        }

        // A new key minted now would be revoked by the removal still in
        // flight, because Morning removes partner keys per user, not per key.
        if ($this->disconnectInProgress($environment, $email)) {
            return new MorningPartnerRequestResult(MorningPartnerRequestOutcome::DISCONNECT_IN_PROGRESS);
        }

        // One Morning account holds one working key for Formy at a time:
        // Morning emails an approval link for a second request, but the link
        // does not work while a key is active (live sandbox test). Ask only
        // when no connection for this address still holds a working key.
        $holder = $this->workingConnectionFor($environment, $email, $reconnect);
        if ($holder !== null) {
            $sameWorkspace = (int) $holder->workspace_id === (int) $workspace->id;

            $this->telemetry()->record(MorningTelemetry::PARTNER_ALREADY_CONNECTED, [
                'workspace_id' => $workspace->id,
                'environment' => $environment,
                'same_workspace' => $sameWorkspace,
            ]);

            return new MorningPartnerRequestResult($sameWorkspace
                ? MorningPartnerRequestOutcome::ALREADY_CONNECTED_HERE
                : MorningPartnerRequestOutcome::ALREADY_CONNECTED_ELSEWHERE);
        }

        if (MorningDurableCache::store()->has($this->quotaKey($environment))) {
            return new MorningPartnerRequestResult(MorningPartnerRequestOutcome::DAILY_QUOTA);
        }

        $base = $this->callbackBaseUrl($environment);

        if ($base === null || !$this->client->isConfigured($environment)) {
            $this->telemetry()->record(MorningTelemetry::PARTNER_MISCONFIGURED, [
                'environment' => $environment,
                'reason' => $base === null ? 'callback_base_url_unusable' : 'partner_code_missing',
            ]);

            return new MorningPartnerRequestResult(MorningPartnerRequestOutcome::PARTNER_MISCONFIGURED);
        }

        [$attempt, $token] = MorningPartnerConnectionAttempt::start($workspace, $user, $environment, $email, $reconnect);

        $url = $base . '/' . self::CALLBACK_PATH . '/' . $token;

        app(MorningPartnerQuota::class)->recordRequest($environment);

        $response = $this->client->requestConnection($environment, $email, $url);

        if ($response->outcome->isSent()) {
            $attempt->forceFill(['request_sent_at' => now()])->save();

            $this->telemetry()->record(MorningTelemetry::PARTNER_REQUEST_SENT, [
                'workspace_id' => $workspace->id,
                'attempt_id' => $attempt->id,
                'environment' => $environment,
                'reconnect' => $reconnect !== null,
            ]);

            return new MorningPartnerRequestResult(MorningPartnerRequestOutcome::SENT, $attempt);
        }

        if ($response->outcome->deliveryUncertain()) {
            // Kept waiting, not failed: if Morning did email the owner, their
            // approval must land on a request that can still accept it.
            $attempt->forceFill([
                'request_sent_at' => now(),
                'last_error_code' => $response->outcome->value,
                'last_error_at' => now(),
            ])->save();
            $this->recordFailure($attempt, $response);

            return new MorningPartnerRequestResult($response->outcome, $attempt);
        }

        $attempt->markFailed(
            $response->outcome->value,
            $response->providerCode !== null ? (string) $response->providerCode : $response->outcome->value,
        );
        $this->recordFailure($attempt, $response);

        if ($response->outcome === MorningPartnerRequestOutcome::ALREADY_PENDING) {
            // The approval emails of two workspaces look the same, so while
            // another one is waiting on this address nobody here can tell
            // which email connects whom. Say so rather than point at "the
            // email in your inbox".
            if ($this->requestedElsewhere($attempt)) {
                $this->telemetry()->record(MorningTelemetry::PARTNER_REQUESTED_ELSEWHERE, [
                    'workspace_id' => $attempt->workspace_id,
                    'attempt_id' => $attempt->id,
                    'environment' => $attempt->environment,
                ]);

                return new MorningPartnerRequestResult(MorningPartnerRequestOutcome::REQUESTED_ELSEWHERE, $attempt);
            }

            return new MorningPartnerRequestResult(MorningPartnerRequestOutcome::ALREADY_PENDING, $this->liveSibling($attempt));
        }

        return new MorningPartnerRequestResult($response->outcome, $attempt, $response->providerMessage);
    }

    /**
     * Withdraw a request, and every other request still waiting for the same
     * email here: after "send again" the owner has several approval emails,
     * and cancelling means none of them connects anything. An approval that
     * already landed is not undone; the caller reads the request back and
     * shows the connection it made.
     */
    public function cancel(MorningPartnerConnectionAttempt $attempt, ?User $actor): bool
    {
        $requests = MorningPartnerConnectionAttempt::query()
            ->siblingsOf($attempt)
            ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
            ->get()
            ->prepend($attempt);

        $cancelled = false;

        foreach ($requests as $request) {
            if (!$request->markCancelled($actor)) {
                continue;
            }

            $cancelled = true;

            $this->telemetry()->record(MorningTelemetry::PARTNER_ATTEMPT_CANCELLED, [
                'workspace_id' => $request->workspace_id,
                'attempt_id' => $request->id,
                'environment' => $request->environment,
            ]);
        }

        return $cancelled;
    }

    /**
     * A connection, in any workspace, whose key for this Morning address
     * still works — checked with a fresh token exchange, so a key the owner
     * deleted inside Morning does not count (and is recorded as cancelled
     * there by the token provider on the way). A check Morning could not
     * answer counts as not proven: the request goes ahead.
     */
    private function workingConnectionFor(string $environment, string $email, ?MorningConnection $reconnect): ?MorningConnection
    {
        $candidates = MorningConnection::query()
            ->where('environment', $environment)
            ->where('auth_mode', MorningConnection::AUTH_MODE_PARTNER)
            ->whereIn('status', [
                MorningConnection::STATUS_PENDING,
                MorningConnection::STATUS_VERIFIED,
                MorningConnection::STATUS_PLAN_PAUSED,
            ])
            ->where('morning_email', $email)
            ->when($reconnect !== null, fn ($query) => $query->whereKeyNot($reconnect->id))
            ->orderByDesc('id')
            ->limit(5)
            ->get();

        $tokens = app(MorningTokenProvider::class);

        foreach ($candidates as $candidate) {
            try {
                $tokens->token($candidate, forceRefresh: true);

                return $candidate;
            } catch (MorningApiException) {
                continue;
            }
        }

        return null;
    }

    /**
     * The public URL Morning will call back, without the token.
     *
     * Laravel answers under /api on the public host, so this is configured
     * rather than derived from route(). It must be absolute, and https
     * wherever a real Morning account could be involved.
     */
    public function callbackBaseUrl(string $environment): ?string
    {
        $base = rtrim((string) config('morning.partner.callback_base_url', ''), '/');
        $scheme = parse_url($base, PHP_URL_SCHEME);
        $host = parse_url($base, PHP_URL_HOST);

        if (!is_string($host) || $host === '' || !in_array($scheme, ['http', 'https'], true)) {
            return null;
        }

        $mustBeHttps = app()->environment('production') || $environment === MorningConnection::ENVIRONMENT_PRODUCTION;

        if ($mustBeHttps && $scheme !== 'https') {
            return null;
        }

        return $base;
    }

    private function quotaKey(string $environment): string
    {
        return 'morning:partner:quota-exhausted:' . $environment;
    }

    private function disconnectInProgress(string $environment, string $email): bool
    {
        return MorningConnection::withTrashed()
            ->where('environment', $environment)
            ->where('morning_email', $email)
            ->where('provider_disconnect', MorningConnection::PROVIDER_DISCONNECT_PENDING)
            ->where('updated_at', '>=', now()->subMinutes(self::DISCONNECT_HOLD_MINUTES))
            ->exists();
    }

    /**
     * Whether the request Morning says is already waiting for this email was
     * sent from another workspace. Requests are per partner and email at
     * Morning, so its approval email would connect that workspace instead.
     */
    private function requestedElsewhere(MorningPartnerConnectionAttempt $attempt): bool
    {
        return MorningPartnerConnectionAttempt::query()
            ->where('environment', $attempt->environment)
            ->where('email', $attempt->email)
            ->where('workspace_id', '!=', $attempt->workspace_id)
            ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
            ->whereNotNull('request_sent_at')
            ->where('expires_at', '>', now())
            ->exists();
    }

    /**
     * Morning refused a duplicate (1010). If this workspace sent that earlier
     * request and it is still within its window — even if the owner cancelled
     * it here — it is the one the waiting approval email belongs to, so it
     * becomes live again rather than leaving an approval nowhere to land.
     */
    private function liveSibling(MorningPartnerConnectionAttempt $attempt): ?MorningPartnerConnectionAttempt
    {
        $sibling = MorningPartnerConnectionAttempt::query()
            ->siblingsOf($attempt)
            ->whereIn('status', [
                MorningPartnerConnectionAttempt::STATUS_PENDING,
                MorningPartnerConnectionAttempt::STATUS_CANCELLED,
            ])
            ->whereNotNull('request_sent_at')
            ->where('expires_at', '>', now())
            ->latest('id')
            ->first();

        if ($sibling === null) {
            return null;
        }

        if ($sibling->status === MorningPartnerConnectionAttempt::STATUS_CANCELLED) {
            $sibling->forceFill([
                'status' => MorningPartnerConnectionAttempt::STATUS_PENDING,
                'cancelled_at' => null,
                'cancelled_by' => null,
            ])->save();
        }

        // Morning just said this request exists, so one whose delivery was
        // uncertain is now known to have gone out.
        if ($sibling->last_error_code === MorningPartnerRequestOutcome::MORNING_UNAVAILABLE->value) {
            $sibling->forceFill(['last_error_code' => null])->save();
        }

        return $sibling;
    }

    private function recordFailure(MorningPartnerConnectionAttempt $attempt, MorningPartnerRequestResponse $response): void
    {
        $context = [
            'workspace_id' => $attempt->workspace_id,
            'attempt_id' => $attempt->id,
            'environment' => $attempt->environment,
            'outcome' => $response->outcome->value,
            'provider_code' => $response->providerCode,
            'status' => $response->status,
        ];

        switch ($response->outcome) {
            case MorningPartnerRequestOutcome::DAILY_QUOTA:
                // Morning's own advice for 3007 is to wait for tomorrow or ask
                // the partner manager for a bigger quota. Until midnight, stop
                // spending requests that cannot succeed.
                MorningDurableCache::store()->put($this->quotaKey($attempt->environment), true, $this->nextLocalMidnight());
                $this->telemetry()->record(MorningTelemetry::PARTNER_QUOTA_EXHAUSTED, $context);
                break;
            case MorningPartnerRequestOutcome::PARTNER_UNAVAILABLE:
                $this->telemetry()->record(MorningTelemetry::PARTNER_ACCOUNT_INACTIVE, $context);
                break;
            case MorningPartnerRequestOutcome::PARTNER_MISCONFIGURED:
                $this->telemetry()->record(MorningTelemetry::PARTNER_MISCONFIGURED, $context + ['reason' => 'partner_code_rejected']);
                break;
            default:
                $this->telemetry()->record(MorningTelemetry::PARTNER_REQUEST_REJECTED, $context);
        }
    }

    /**
     * Morning does not document when its daily quota resets. Israel's
     * midnight is the best guess for an Israeli provider; see the runbook.
     */
    private function nextLocalMidnight(): Carbon
    {
        return now('Asia/Jerusalem')->addDay()->startOfDay()->utc();
    }

    private function reaskAfterMinutes(): int
    {
        $configured = config('morning.partner.reask_after_minutes');

        return is_numeric($configured) && (int) $configured >= 1 ? (int) $configured : self::REASK_AFTER_MINUTES;
    }

    private function telemetry(): MorningTelemetry
    {
        return app(MorningTelemetry::class);
    }
}
