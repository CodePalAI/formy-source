<?php

namespace App\Service\Morning\Partner;

use App\Jobs\Morning\DisconnectMorningPartnerUserJob;
use App\Jobs\Morning\VerifyMorningPartnerConnectionJob;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\MorningTokenProvider;
use Illuminate\Support\Facades\DB;
use JsonException;

/**
 * Settles one approval callback from Morning.
 *
 * Morning POSTs `{bid, email, id, key: {..., id, secret}}` — the business id,
 * the approving user's masked id and login email, and an API key it just
 * created for their business — to the URL of one approval request, signed in
 * `X-Data-Signature`. Nothing here trusts the body before the signature over
 * its raw bytes checks out, and nothing is stored unless the request it names
 * was really waiting.
 *
 * How each request state is settled:
 *
 * - pending: the email must be the one Formy asked about; the request is
 *   claimed atomically and the key encrypted into a new connection.
 * - consumed: the same key again is a replay (200, nothing new). A different
 *   key for the same Morning user is stored as an extra connection, attached
 *   to no form — Morning may create one key per business of the user. Any
 *   other user is refused.
 * - cancelled, failed or expired: if another request for the same email is
 *   still waiting, this approval completes that one — any of the approval
 *   emails works while the owner is still waiting. Otherwise the key is
 *   dropped (never stored) and Morning is asked to remove the connection,
 *   unless the same Morning user is connected to Formy some other way.
 * - superseded: a sibling request already connected this email. A second
 *   approval is a duplicate; its key is dropped.
 *
 * The body, the key, the partner code and the token never reach a log line.
 */
class MorningPartnerCallbackHandler
{
    /**
     * How long after an approval another key may still arrive on its URL and
     * be kept (Morning may send one per business). Later than this it is not
     * part of that approval.
     */
    public const ADDITIONAL_KEY_WINDOW_MINUTES = 60;

    public function __construct(private readonly MorningPartnerClient $client)
    {
    }

    public function handle(string $token, string $rawBody, ?string $signature): MorningPartnerCallbackResult
    {
        $attempt = MorningPartnerConnectionAttempt::findByToken($token);

        if ($attempt === null) {
            $this->telemetry()->record(MorningTelemetry::PARTNER_CALLBACK_REJECTED, ['reason' => 'unknown_token']);

            return MorningPartnerCallbackResult::rejected(404, 'unknown_token');
        }

        $code = $this->client->code((string) $attempt->environment);

        if ($code === null) {
            $this->telemetry()->record(MorningTelemetry::PARTNER_MISCONFIGURED, [
                'environment' => $attempt->environment,
                'reason' => 'partner_code_missing_on_callback',
                'attempt_id' => $attempt->id,
            ]);

            // 503 so that, if Morning retries, the approval lands once the
            // code is back in place.
            return MorningPartnerCallbackResult::rejected(503, 'partner_code_missing', $attempt);
        }

        $check = MorningPartnerSignature::check($rawBody, $signature, $code);

        if ($check !== MorningPartnerSignature::VALID) {
            $this->telemetry()->record(MorningTelemetry::PARTNER_CALLBACK_SIGNATURE_INVALID, [
                'reason' => $check,
                'attempt_id' => $attempt->id,
                'workspace_id' => $attempt->workspace_id,
                'environment' => $attempt->environment,
            ]);

            return MorningPartnerCallbackResult::rejected(401, $check, $attempt);
        }

        $payload = $this->parse($rawBody);

        if ($payload === null) {
            $this->telemetry()->record(MorningTelemetry::PARTNER_CALLBACK_REJECTED, [
                'reason' => 'invalid_payload',
                'attempt_id' => $attempt->id,
            ]);

            return MorningPartnerCallbackResult::rejected(400, 'invalid_payload', $attempt);
        }

        $result = DB::transaction(fn () => $this->settle((int) $attempt->id, $payload));

        $this->record($result, $payload);

        return $result;
    }

    /**
     * Work that must not run inside the transaction: dispatching the
     * verification, asking Morning to remove a dropped key's connection, and
     * the security email. A failure here propagates so the controller answers
     * 5xx and a Morning retry — which settles as a replay — redoes it.
     */
    public function afterCommit(MorningPartnerCallbackResult $result): void
    {
        if ($result->createdConnection()) {
            VerifyMorningPartnerConnectionJob::dispatch((int) $result->connection->id);
            app(MorningPartnerNotifier::class)->connected($result->connection);

            return;
        }

        if ($result->reason === MorningPartnerCallbackResult::REPLAYED
            && $result->connection !== null
            && !$result->connection->trashed()) {
            if ($result->connection->status === MorningConnection::STATUS_PENDING) {
                VerifyMorningPartnerConnectionJob::dispatch((int) $result->connection->id);
            }

            // Once per connection; a retry is how a security email that failed
            // to queue the first time still goes out.
            app(MorningPartnerNotifier::class)->connected($result->connection);

            return;
        }

        if ($result->providerDisconnect !== null) {
            DisconnectMorningPartnerUserJob::dispatch(
                $result->providerDisconnect['environment'],
                $result->providerDisconnect['email'],
                $result->providerDisconnect['morning_user_id'],
            );
        }
    }

    /**
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function settle(int $attemptId, array $payload): MorningPartnerCallbackResult
    {
        $attempt = MorningPartnerConnectionAttempt::query()->lockForUpdate()->findOrFail($attemptId);
        $attempt->recordCallback();

        return match ($attempt->status) {
            MorningPartnerConnectionAttempt::STATUS_PENDING => $attempt->isRedeemable()
                ? $this->complete($attempt, $payload)
                : $this->late($attempt, $payload),
            MorningPartnerConnectionAttempt::STATUS_CONSUMED => $this->alreadyCompleted($attempt, $payload),
            MorningPartnerConnectionAttempt::STATUS_SUPERSEDED => new MorningPartnerCallbackResult(
                200,
                MorningPartnerCallbackResult::DUPLICATE_DISCARDED,
                $attempt,
            ),
            MorningPartnerConnectionAttempt::STATUS_FAILED => $attempt->failure_reason === MorningPartnerCallbackResult::EMAIL_MISMATCH
                ? $this->refuse(MorningPartnerCallbackResult::EMAIL_MISMATCH, $attempt, $payload)
                : $this->late($attempt, $payload),
            default => $this->late($attempt, $payload),
        };
    }

    /**
     * Complete a waiting request with this key.
     *
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function complete(
        MorningPartnerConnectionAttempt $attempt,
        array $payload,
        bool $viaSibling = false,
    ): MorningPartnerCallbackResult {
        if (!hash_equals((string) $attempt->email, $payload['email'])) {
            $attempt->markFailed(MorningPartnerCallbackResult::EMAIL_MISMATCH);

            return $this->refuse(MorningPartnerCallbackResult::EMAIL_MISMATCH, $attempt, $payload);
        }

        if (!$attempt->claim()) {
            // Lost a race to a concurrent callback. For the request's own
            // callback that is a replay or an extra key; for an approval that
            // only borrowed a waiting sibling, it is a second approval.
            return $viaSibling
                ? new MorningPartnerCallbackResult(200, MorningPartnerCallbackResult::DUPLICATE_DISCARDED, $attempt)
                : $this->alreadyCompleted($attempt->fresh(), $payload);
        }

        // Provably the same Morning user and business as a connection this
        // workspace already has (a reconnect, or a fresh approval after the
        // owner deleted Formy's key inside Morning): renew that connection's
        // key instead of growing a second card for the same business.
        $reconnected = $this->reconnectInPlace($attempt, $payload);
        if ($reconnected !== null) {
            MorningPartnerConnectionAttempt::query()
                ->siblingsOf($attempt)
                ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
                ->update([
                    'status' => MorningPartnerConnectionAttempt::STATUS_SUPERSEDED,
                    'updated_at' => now(),
                ]);

            return $reconnected;
        }

        $connection = $this->createConnection($attempt, $payload);
        $attempt->forceFill(['morning_connection_id' => $connection->id])->save();

        MorningPartnerConnectionAttempt::query()
            ->siblingsOf($attempt)
            ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
            ->update([
                'status' => MorningPartnerConnectionAttempt::STATUS_SUPERSEDED,
                'updated_at' => now(),
            ]);

        return new MorningPartnerCallbackResult(200, MorningPartnerCallbackResult::CONNECTED, $attempt, $connection);
    }

    /**
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function alreadyCompleted(MorningPartnerConnectionAttempt $attempt, array $payload): MorningPartnerCallbackResult
    {
        $delivered = MorningConnection::withTrashed()
            ->where('partner_attempt_id', $attempt->id)
            ->orderBy('id')
            ->get();

        foreach ($delivered as $connection) {
            if (hash_equals((string) $connection->api_key_id, $payload['key_id'])) {
                return new MorningPartnerCallbackResult(200, MorningPartnerCallbackResult::REPLAYED, $attempt, $connection);
            }
        }

        $primary = $delivered->firstWhere('id', $attempt->morning_connection_id) ?? $delivered->first();

        $sameUser = $primary !== null
            && hash_equals((string) $primary->morning_user_id, $payload['user_id'])
            && hash_equals((string) $primary->morning_email, $payload['email']);

        if (!$sameUser) {
            return $this->refuse(MorningPartnerCallbackResult::IDENTITY_MISMATCH, $attempt, $payload);
        }

        // The connection this approval made was disconnected since. A new key
        // arriving now must not bring it back; Morning is asked to remove it
        // unless that Morning user is connected to Formy some other way.
        if ($primary->trashed() || $primary->status === MorningConnection::STATUS_REVOKED) {
            return new MorningPartnerCallbackResult(
                200,
                MorningPartnerCallbackResult::LATE_DISCARDED,
                $attempt,
                providerDisconnect: [
                    'environment' => (string) $attempt->environment,
                    'email' => $payload['email'],
                    'morning_user_id' => $payload['user_id'],
                ],
            );
        }

        // Too long after the approval to be one of its keys. The user is
        // connected, so nothing is removed at Morning: that would revoke the
        // live connection too.
        if ($attempt->consumed_at === null
            || $attempt->consumed_at->lt(now()->subMinutes(self::ADDITIONAL_KEY_WINDOW_MINUTES))) {
            return new MorningPartnerCallbackResult(200, MorningPartnerCallbackResult::DUPLICATE_DISCARDED, $attempt);
        }

        if ($this->isDuplicateBusinessApproval($attempt, $payload)) {
            return new MorningPartnerCallbackResult(200, MorningPartnerCallbackResult::DUPLICATE_BUSINESS, $attempt);
        }

        $connection = $this->createConnection($attempt, $payload);

        return new MorningPartnerCallbackResult(200, MorningPartnerCallbackResult::ADDITIONAL_KEY, $attempt, $connection);
    }

    /**
     * An approval for a request that is no longer waiting.
     *
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function late(MorningPartnerConnectionAttempt $attempt, array $payload): MorningPartnerCallbackResult
    {
        // Checked here as well as in complete(): a sibling is found by this
        // request's email, so a callback naming someone else must be refused
        // before it can fail a request that is still genuinely waiting.
        if (!hash_equals((string) $attempt->email, $payload['email'])) {
            return $this->refuse(MorningPartnerCallbackResult::EMAIL_MISMATCH, $attempt, $payload);
        }

        $sibling = MorningPartnerConnectionAttempt::query()
            ->siblingsOf($attempt)
            ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
            ->latest('id')
            ->get()
            ->first(fn (MorningPartnerConnectionAttempt $candidate) => $candidate->isRedeemable());

        if ($sibling !== null) {
            return $this->complete($sibling, $payload, viaSibling: true);
        }

        return new MorningPartnerCallbackResult(
            200,
            MorningPartnerCallbackResult::LATE_DISCARDED,
            $attempt,
            providerDisconnect: [
                'environment' => (string) $attempt->environment,
                'email' => $payload['email'],
                'morning_user_id' => $payload['user_id'],
            ],
        );
    }

    /**
     * An approval from a Morning account other than the one asked. Its key is
     * never stored, and Morning is asked to remove the connection it just
     * made for that account — unless that account is connected to Formy some
     * other way (the removal job checks).
     *
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function refuse(string $reason, MorningPartnerConnectionAttempt $attempt, array $payload): MorningPartnerCallbackResult
    {
        return MorningPartnerCallbackResult::rejected(409, $reason, $attempt, [
            'environment' => (string) $attempt->environment,
            'email' => $payload['email'],
            'morning_user_id' => $payload['user_id'],
        ]);
    }

    /**
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function createConnection(MorningPartnerConnectionAttempt $attempt, array $payload): MorningConnection
    {
        return MorningConnection::create([
            'workspace_id' => $attempt->workspace_id,
            // The owner can rename it; until then the Morning email is the
            // most recognisable label there is.
            'name' => $payload['email'],
            'environment' => $attempt->environment,
            'auth_mode' => MorningConnection::AUTH_MODE_PARTNER,
            'morning_user_id' => $payload['user_id'],
            'morning_business_id' => $payload['business_id'],
            'morning_email' => $payload['email'],
            'partner_attempt_id' => $attempt->id,
            'api_key_id' => $payload['key_id'],
            'api_key_secret' => $payload['secret'],
            'status' => MorningConnection::STATUS_PENDING,
            'created_by' => $attempt->user_id,
            'updated_by' => $attempt->user_id,
        ]);
    }

    /**
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function reconnectInPlace(MorningPartnerConnectionAttempt $attempt, array $payload): ?MorningPartnerCallbackResult
    {
        $connection = $this->sameBusinessConnection($attempt, $payload);

        if ($connection === null) {
            return null;
        }

        $tokens = app(MorningTokenProvider::class);
        $tokens->forget($connection);

        $connection->forceFill([
            'name' => $connection->name ?: $payload['email'],
            'morning_email' => $payload['email'],
            'partner_attempt_id' => $attempt->id,
            'api_key_id' => $payload['key_id'],
            'api_key_secret' => $payload['secret'],
            'credential_version' => ((int) $connection->credential_version) + 1,
            'status' => MorningConnection::STATUS_PENDING,
            'last_verified_at' => null,
            'last_error_at' => null,
            'last_error_code' => null,
            'last_error_message' => null,
            'provider_disconnect' => null,
            'provider_disconnected_at' => null,
            'updated_by' => $attempt->user_id,
        ])->save();

        $tokens->forget($connection->fresh());
        $attempt->forceFill(['morning_connection_id' => $connection->id])->save();

        $this->telemetry()->record(MorningTelemetry::PARTNER_RECONNECTED_IN_PLACE, [
            'workspace_id' => $attempt->workspace_id,
            'attempt_id' => $attempt->id,
            'connection_id' => $connection->id,
            'environment' => $attempt->environment,
        ]);

        return new MorningPartnerCallbackResult(
            200,
            MorningPartnerCallbackResult::RECONNECTED_IN_PLACE,
            $attempt,
            $connection->fresh(),
        );
    }

    /**
     * The workspace's connection for exactly this Morning user and business,
     * if there is one: the reconnect target first, otherwise any connection
     * that is not revoked. Without a business id on both sides nothing is
     * provably the same business, and a new connection is made instead.
     *
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function sameBusinessConnection(MorningPartnerConnectionAttempt $attempt, array $payload): ?MorningConnection
    {
        if ($payload['business_id'] === null) {
            return null;
        }

        $matches = fn (?MorningConnection $connection) => $connection !== null
            && !$connection->trashed()
            && $connection->morning_business_id !== null
            && hash_equals((string) $connection->morning_user_id, $payload['user_id'])
            && hash_equals((string) $connection->morning_business_id, $payload['business_id']);

        if ($attempt->reconnect_connection_id !== null) {
            $target = $attempt->reconnectConnection()->lockForUpdate()->first();
            if ($matches($target)) {
                return $target;
            }
        }

        $existing = MorningConnection::query()
            ->where('workspace_id', $attempt->workspace_id)
            ->where('environment', $attempt->environment)
            ->where('auth_mode', MorningConnection::AUTH_MODE_PARTNER)
            ->where('status', '!=', MorningConnection::STATUS_REVOKED)
            ->where('morning_user_id', $payload['user_id'])
            ->where('morning_business_id', $payload['business_id'])
            ->orderByDesc('id')
            ->lockForUpdate()
            ->first();

        return $matches($existing) ? $existing : null;
    }

    /**
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function isDuplicateBusinessApproval(MorningPartnerConnectionAttempt $attempt, array $payload): bool
    {
        if ($payload['business_id'] === null) {
            return false;
        }

        return MorningConnection::query()
            ->where('workspace_id', $attempt->workspace_id)
            ->where('environment', $attempt->environment)
            ->where('auth_mode', MorningConnection::AUTH_MODE_PARTNER)
            ->where('status', '!=', MorningConnection::STATUS_REVOKED)
            ->where('morning_user_id', $payload['user_id'])
            ->where('morning_business_id', $payload['business_id'])
            ->exists();
    }

    /**
     * Strictly the documented shape: `{bid, id, email, key: {id, secret}}`.
     *
     * @return array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string}|null
     */
    private function parse(string $raw): ?array
    {
        try {
            $data = json_decode($raw, true, 16, JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING);
        } catch (JsonException) {
            return null;
        }

        if (!is_array($data) || array_is_list($data)) {
            return null;
        }

        $userId = is_int($data['id'] ?? null) ? (string) $data['id'] : ($data['id'] ?? null);
        // The business id is optional: tolerated when missing or malformed,
        // never a reason to refuse a signed approval.
        $businessId = is_int($data['bid'] ?? null) ? (string) $data['bid'] : ($data['bid'] ?? null);
        $businessId = is_string($businessId) && trim($businessId) !== '' && strlen(trim($businessId)) <= 128
            ? trim($businessId)
            : null;
        $email = $data['email'] ?? null;
        $key = $data['key'] ?? null;

        if (!is_string($userId) || $userId === '' || strlen($userId) > 128) {
            return null;
        }

        if (!is_string($email) || strlen($email) > 254 || filter_var(trim($email), FILTER_VALIDATE_EMAIL) === false) {
            return null;
        }

        if (!is_array($key)) {
            return null;
        }

        $keyId = is_int($key['id'] ?? null) ? (string) $key['id'] : ($key['id'] ?? null);
        $secret = $key['secret'] ?? null;

        if (!is_string($keyId) || $keyId === '' || strlen($keyId) > 255) {
            return null;
        }

        if (!is_string($secret) || $secret === '' || strlen($secret) > 512) {
            return null;
        }

        $fields = array_keys($data);
        foreach (array_keys($key) as $keyField) {
            $fields[] = 'key.' . $keyField;
        }
        sort($fields);

        return [
            'user_id' => $userId,
            'business_id' => $businessId,
            'email' => MorningPartnerConnectionAttempt::normalizeEmail($email),
            'key_id' => $keyId,
            'secret' => $secret,
            // Field *names* only, so the live test can confirm the documented
            // shape without anything identifying reaching a log.
            'fields' => implode(',', array_map(static fn ($field) => mb_substr((string) $field, 0, 40), $fields)),
        ];
    }

    /**
     * @param array{user_id: string, business_id: ?string, email: string, key_id: string, secret: string, fields: string} $payload
     */
    private function record(MorningPartnerCallbackResult $result, array $payload): void
    {
        $context = [
            'reason' => $result->reason,
            'attempt_id' => $result->attempt?->id,
            'workspace_id' => $result->attempt?->workspace_id,
            'environment' => $result->attempt?->environment,
            'connection_id' => $result->connection?->id,
            'callback_count' => $result->attempt?->callback_count,
        ];

        $event = match ($result->reason) {
            MorningPartnerCallbackResult::CONNECTED => MorningTelemetry::PARTNER_CALLBACK_ACCEPTED,
            MorningPartnerCallbackResult::ADDITIONAL_KEY => MorningTelemetry::PARTNER_CALLBACK_ADDITIONAL_KEY,
            MorningPartnerCallbackResult::REPLAYED => MorningTelemetry::PARTNER_CALLBACK_REPLAYED,
            MorningPartnerCallbackResult::RECONNECTED_IN_PLACE => MorningTelemetry::PARTNER_CALLBACK_ACCEPTED,
            MorningPartnerCallbackResult::LATE_DISCARDED,
            MorningPartnerCallbackResult::DUPLICATE_BUSINESS,
            MorningPartnerCallbackResult::DUPLICATE_DISCARDED => MorningTelemetry::PARTNER_CALLBACK_LATE_DISCARDED,
            default => MorningTelemetry::PARTNER_CALLBACK_IDENTITY_MISMATCH,
        };

        if (in_array($event, [MorningTelemetry::PARTNER_CALLBACK_ACCEPTED, MorningTelemetry::PARTNER_CALLBACK_ADDITIONAL_KEY], true)) {
            $context['fields'] = $payload['fields'];
        }

        $this->telemetry()->record($event, $context);
    }

    private function telemetry(): MorningTelemetry
    {
        return app(MorningTelemetry::class);
    }
}
