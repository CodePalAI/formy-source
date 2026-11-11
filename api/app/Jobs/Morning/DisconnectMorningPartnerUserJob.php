<?php

namespace App\Jobs\Morning;

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningOutcome;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\Partner\MorningPartnerClient;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Throwable;

/**
 * Asks Morning to remove a user's connection to Formy
 * (`DELETE /partners/users/connection?email=`).
 *
 * Morning removes *every* partner key of that user, for every business, and
 * emails them about it. So this only runs when no live Formy connection — in
 * any workspace — still uses the same Morning user in the same environment,
 * and it checks that again right before calling, because a reconnect may
 * have landed since the disconnect was decided.
 */
class DisconnectMorningPartnerUserJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 5;

    public int $timeout = 60;

    public function __construct(
        public readonly string $environment,
        public readonly string $email,
        public readonly ?string $morningUserId,
        public readonly ?int $connectionId = null,
    ) {
    }

    /**
     * @return list<int>
     */
    public function backoff(): array
    {
        return [30, 120, 600, 1800];
    }

    public function handle(MorningPartnerClient $client): void
    {
        $connection = $this->connectionId !== null
            ? MorningConnection::withTrashed()->find($this->connectionId)
            : null;

        $shared = MorningConnection::query()
            ->sharingMorningUser($this->environment, $this->morningUserId, $this->email)
            ->exists();

        if ($shared) {
            $connection?->forceFill(['provider_disconnect' => MorningConnection::PROVIDER_DISCONNECT_KEPT_SHARED])->save();

            return;
        }

        // An approval email for this address is still out, in any workspace.
        // If it is approved while the removal is on its way, Morning mints
        // the new key first and the removal revokes it. Leave the removal
        // pending instead: the daily reconciliation queues it again, by when
        // the approval either connected (and the removal is skipped above) or
        // expired.
        if ($this->approvalOutstanding()) {
            $connection?->forceFill(['provider_disconnect' => MorningConnection::PROVIDER_DISCONNECT_PENDING])->save();
            $connection?->touch();

            app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_PROVIDER_DISCONNECT_DEFERRED, [
                'connection_id' => $this->connectionId,
                'environment' => $this->environment,
            ]);

            return;
        }

        try {
            $result = $client->disconnect($this->environment, $this->email);
        } catch (MorningApiException $e) {
            if ($e->outcome === MorningOutcome::RETRYABLE) {
                throw $e;
            }

            $this->markFailed($connection, $e->errorCode);

            return;
        }

        $connection?->forceFill([
            'provider_disconnect' => $result,
            'provider_disconnected_at' => now(),
        ])->save();

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_PROVIDER_DISCONNECTED, [
            'connection_id' => $this->connectionId,
            'environment' => $this->environment,
            'result' => $result,
        ]);
    }

    private function approvalOutstanding(): bool
    {
        $grace = (int) config('morning.partner.callback_grace_minutes', 60);

        return MorningPartnerConnectionAttempt::query()
            ->where('environment', $this->environment)
            ->where('email', MorningPartnerConnectionAttempt::normalizeEmail($this->email))
            ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
            ->whereNotNull('request_sent_at')
            ->where('expires_at', '>', now()->subMinutes($grace))
            ->exists();
    }

    public function failed(?Throwable $exception): void
    {
        $connection = $this->connectionId !== null
            ? MorningConnection::withTrashed()->find($this->connectionId)
            : null;

        $this->markFailed($connection, $exception instanceof MorningApiException ? $exception->errorCode : 'unavailable');
    }

    private function markFailed(?MorningConnection $connection, ?string $code): void
    {
        $connection?->forceFill(['provider_disconnect' => MorningConnection::PROVIDER_DISCONNECT_FAILED])->save();

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_PROVIDER_DISCONNECT_FAILED, [
            'connection_id' => $this->connectionId,
            'environment' => $this->environment,
            'code' => $code,
        ]);
    }
}
