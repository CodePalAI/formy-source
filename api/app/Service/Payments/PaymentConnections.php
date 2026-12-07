<?php

namespace App\Service\Payments;

use App\Models\AdminAuditLog;
use App\Models\Payments\PaymentConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Payments\Providers\CredentialCheck;
use App\Service\Payments\Providers\InvalidConnectionInputException;
use App\Service\Payments\Providers\PaymentProviderRegistry;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;

/**
 * Connecting a workspace's own payment terminal, and everything after.
 *
 * Nothing is stored until the provider has accepted the credentials: a
 * connection exists only in a state that can take a payment. Revoking keeps
 * the credentials for a short grace period, so payments already on the
 * provider's page can still be verified, then purges them.
 */
class PaymentConnections
{
    public function __construct(
        private readonly PaymentProviderRegistry $providers,
        private readonly PaymentAlerter $alerter,
    ) {
    }

    /**
     * @param  array<string, mixed>  $input  the provider's connect form
     *
     * @throws InvalidConnectionInputException
     * @throws PaymentConnectionException
     */
    public function connect(Workspace $workspace, User $user, string $providerKey, array $input, ?string $label = null): PaymentConnection
    {
        $provider = $this->providers->get($providerKey);
        $draft = $provider->draftFromInput($input);
        $isTest = PaymentsAvailability::isTestTerminal($draft->accountIdentifier);

        if ($isTest && !PaymentsAvailability::canUseTestTerminal($user)) {
            throw new PaymentConnectionException('test_terminal_staff_only', PaymentConnectionException::OUTCOME_INVALID, 'terminal_number');
        }

        $existing = PaymentConnection::query()
            ->where('workspace_id', $workspace->id)
            ->where('provider', $providerKey)
            ->where('account_identifier', $draft->accountIdentifier)
            ->first();

        if ($existing !== null && !$existing->isRevoked()) {
            throw new PaymentConnectionException(
                'already_connected',
                PaymentConnectionException::OUTCOME_CONFLICT,
                'terminal_number',
                existing: $existing,
            );
        }

        $check = $provider->checkCredentials($draft);
        if (!$check->passed()) {
            throw PaymentConnectionException::fromCheck($check);
        }

        $verified = [
            'credentials' => $draft->credentials,
            'environment' => $isTest ? PaymentConnection::ENVIRONMENT_TEST : PaymentConnection::ENVIRONMENT_LIVE,
            'status' => PaymentConnection::STATUS_VERIFIED,
            'last_checked_at' => now(),
            'last_error_code' => null,
            'invalid_since' => null,
            'revoked_at' => null,
            'credentials_purged_at' => null,
            'updated_by' => $user->id,
        ];

        try {
            if ($existing !== null) {
                // The same terminal again after a disconnect: one row per
                // terminal, so the forms that used it work again.
                $existing->forceFill($verified + [
                    'label' => self::cleanLabel($label) ?? $existing->label,
                    'credentials_version' => (int) $existing->credentials_version + 1,
                ])->save();

                $this->audit('integration.payment_connection_reconnected', $existing, $user);

                return $existing;
            }

            $connection = (new PaymentConnection())->forceFill($verified + [
                'workspace_id' => $workspace->id,
                'provider' => $providerKey,
                'account_identifier' => $draft->accountIdentifier,
                'label' => self::cleanLabel($label) ?? self::defaultLabel($draft->accountIdentifier, $isTest),
                'onboarding_source' => PaymentConnection::SOURCE_MANUAL,
                'created_by' => $user->id,
            ]);
            $connection->save();
        } catch (UniqueConstraintViolationException) {
            // Two connects for the same terminal at once; the other one won.
            throw new PaymentConnectionException('already_connected', PaymentConnectionException::OUTCOME_CONFLICT, 'terminal_number');
        }

        $this->audit('integration.payment_connection_created', $connection, $user);

        return $connection;
    }

    public function rename(PaymentConnection $connection, User $user, string $label): PaymentConnection
    {
        $connection->forceFill([
            'label' => self::cleanLabel($label) ?? self::defaultLabel($connection->account_identifier, $connection->isTestEnvironment()),
            'updated_by' => $user->id,
        ])->save();

        return $connection;
    }

    /**
     * Replace the API name of a connected terminal ("update details"). The
     * terminal itself never changes: another terminal is another connection.
     *
     * @param  array<string, mixed>  $input
     *
     * @throws InvalidConnectionInputException
     * @throws PaymentConnectionException
     */
    public function rotate(PaymentConnection $connection, User $user, array $input): PaymentConnection
    {
        if ($connection->isTestEnvironment() && !PaymentsAvailability::canUseTestTerminal($user)) {
            throw new PaymentConnectionException('test_terminal_staff_only', PaymentConnectionException::OUTCOME_INVALID, 'terminal_number');
        }

        $provider = $this->providers->get($connection->provider);
        $draft = $provider->draftFromInput(['terminal_number' => $connection->account_identifier] + $input);

        $check = $provider->checkCredentials($draft);
        if (!$check->passed()) {
            throw PaymentConnectionException::fromCheck($check);
        }

        $connection->forceFill([
            'credentials' => $draft->credentials,
            'credentials_version' => (int) $connection->credentials_version + 1,
            'status' => PaymentConnection::STATUS_VERIFIED,
            'last_checked_at' => now(),
            'last_error_code' => null,
            'invalid_since' => null,
            'updated_by' => $user->id,
        ])->save();

        $this->audit('integration.payment_connection_rotated', $connection, $user);

        return $connection;
    }

    /** Check the stored credentials with the provider, creating nothing. */
    public function check(PaymentConnection $connection, ?User $user = null): CredentialCheck
    {
        $check = $this->providers->get($connection->provider)->healthCheck($connection);
        $this->recordCheck($connection, $check);

        if ($user !== null) {
            $this->audit('integration.payment_connection_checked', $connection, $user, ['outcome' => $check->outcome]);
        }

        return $check;
    }

    /**
     * Only a definite answer changes the status. Not reaching the provider
     * says nothing about the credentials.
     */
    public function recordCheck(PaymentConnection $connection, CredentialCheck $check): void
    {
        if ($connection->isRevoked() || $check->outcome === CredentialCheck::INCONCLUSIVE) {
            return;
        }

        if ($check->passed()) {
            $connection->forceFill([
                'status' => PaymentConnection::STATUS_VERIFIED,
                'last_checked_at' => now(),
                'last_error_code' => null,
                'invalid_since' => null,
            ])->save();
            $this->alerter->clearConnection($connection);

            return;
        }

        $connection->forceFill([
            'status' => PaymentConnection::STATUS_INVALID,
            'last_checked_at' => now(),
            'last_error_code' => mb_substr((string) ($check->reason ?? $check->providerCode ?? 'invalid'), 0, 32),
            'invalid_since' => $connection->invalid_since ?? now(),
        ])->save();

        $this->alerter->connectionInvalid($connection);
    }

    public function revoke(PaymentConnection $connection, User $user): void
    {
        if ($connection->isRevoked()) {
            return;
        }

        $connection->forceFill([
            'status' => PaymentConnection::STATUS_REVOKED,
            'revoked_at' => now(),
            'updated_by' => $user->id,
        ])->save();

        $this->audit('integration.payment_connection_revoked', $connection, $user);
    }

    /**
     * Forget the credentials of connections revoked longer ago than the
     * grace period. Returns how many were purged.
     */
    public function purgeRevokedCredentials(): int
    {
        $grace = (int) config('payments.cardcom.revoked_credentials_grace_hours', 48);

        /** @var Collection<int, PaymentConnection> $due */
        $due = PaymentConnection::query()
            ->where('status', PaymentConnection::STATUS_REVOKED)
            ->whereNull('credentials_purged_at')
            ->where('revoked_at', '<=', now()->subHours($grace))
            ->limit(500)
            ->get();

        $due->each(fn (PaymentConnection $connection) => $connection->forceFill([
            'credentials' => null,
            'credentials_purged_at' => now(),
        ])->save());

        return $due->count();
    }

    public static function defaultLabel(string $accountIdentifier, bool $isTest): string
    {
        return $isTest
            ? trans('messages.payments.connection.test_label')
            : trans('messages.payments.connection.default_label', ['terminal' => $accountIdentifier]);
    }

    private static function cleanLabel(?string $label): ?string
    {
        if ($label === null) {
            return null;
        }

        $clean = trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $label));

        return $clean === '' ? null : mb_substr($clean, 0, 120);
    }

    /** @param  array<string, scalar|null>  $meta */
    private function audit(string $action, PaymentConnection $connection, User $user, array $meta = []): void
    {
        AuditLogger::record($action, [
            'actor' => $user,
            'category' => AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $connection,
            'workspace_id' => $connection->workspace_id,
            'summary' => sprintf('%s terminal %s: %s', $connection->provider, $connection->account_identifier, $action),
            'meta' => $meta + [
                'provider' => $connection->provider,
                'connection' => $connection->public_id,
                'terminal' => $connection->account_identifier,
                'environment' => $connection->environment,
                'credentials_version' => (int) $connection->credentials_version,
            ],
        ]);
    }
}
