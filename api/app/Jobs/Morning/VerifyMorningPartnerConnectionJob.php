<?php

namespace App\Jobs\Morning;

use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningConnectionVerifier;
use App\Service\Morning\MorningOutcome;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Throwable;

/**
 * Proves a key that just arrived from an approval actually works.
 *
 * The callback answers Morning straight away and leaves this to the queue:
 * a token exchange against Morning's IdP, then a read of the business's
 * document defaults, after which the connection is `verified` and can issue.
 * Both calls create nothing at Morning, so retrying a transport failure is
 * safe; a definitive refusal marks the connection invalid with a reason the
 * owner sees on the connect screen.
 */
class VerifyMorningPartnerConnectionJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 3;

    public int $timeout = 120;

    public function __construct(public readonly int $connectionId)
    {
    }

    /**
     * @return list<int>
     */
    public function backoff(): array
    {
        return [10, 60];
    }

    public function handle(MorningConnectionVerifier $verifier): void
    {
        $connection = MorningConnection::query()->find($this->connectionId);

        // Already verified by a replayed callback's job, re-checked by hand,
        // disconnected, or refused: nothing left to prove.
        if ($connection === null || $connection->status !== MorningConnection::STATUS_PENDING) {
            return;
        }

        try {
            $verifier->verify($connection);
        } catch (MorningApiException $e) {
            if ($e->outcome === MorningOutcome::RETRYABLE) {
                throw $e;
            }

            app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_VERIFICATION_FAILED, [
                'connection_id' => $connection->id,
                'workspace_id' => $connection->workspace_id,
                'environment' => $connection->environment,
                'code' => $e->errorCode,
            ]);

            return;
        }

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_CONNECTED, [
            'connection_id' => $connection->id,
            'workspace_id' => $connection->workspace_id,
            'environment' => $connection->environment,
        ]);
    }

    /**
     * Retries ran out on a Morning that would not answer. Say so rather than
     * leave the owner watching "checking the connection" forever; a re-check
     * from settings tries again.
     */
    public function failed(?Throwable $exception): void
    {
        $connection = MorningConnection::query()->find($this->connectionId);

        if ($connection === null || $connection->status !== MorningConnection::STATUS_PENDING) {
            return;
        }

        $connection->markInvalid('verification_unavailable', trans('messages.morning.partner.verification_unavailable'));

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_VERIFICATION_FAILED, [
            'connection_id' => $connection->id,
            'workspace_id' => $connection->workspace_id,
            'environment' => $connection->environment,
            'code' => 'verification_unavailable',
        ]);
    }
}
