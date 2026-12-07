<?php

namespace App\Jobs\Fireberry;

use App\Models\Fireberry\FireberryReturn;
use App\Service\Fireberry\Connector\FireberryApiException;
use App\Service\Fireberry\Connector\FireberryClient;
use App\Service\Fireberry\FireberryAvailability;
use App\Service\Fireberry\Returns\FireberryWriteBack;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

/**
 * Background write-back of one completed form to its Fireberry card, with
 * the organization's token. Spends the customer's own API quota, so it
 * stays well under Fireberry's per-minute limit and retries gently.
 *
 * It writes only while it holds the return's claim, the same one a component
 * takes to write in the browser, so a component, a second job or a retry
 * never writes the same fields, note or document twice.
 */
class FireberryWriteBackJob implements ShouldQueue, ShouldBeUnique
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 6;

    /**
     * The unique lock outlives every wait between attempts (release(900)
     * while Fireberry is off or paused, backoff up to 1800), so a second job
     * for the same return is never queued behind a released one. Laravel
     * lets it go when the job finishes or finally fails.
     */
    public int $uniqueFor = 10800;

    public function __construct(public int $returnId)
    {
    }

    public function uniqueId(): string
    {
        return 'fireberry-write-back:' . $this->returnId;
    }

    /** @return list<int> */
    public function backoff(): array
    {
        return [30, 120, 300, 900, 1800];
    }

    public function handle(FireberryWriteBack $writeBack): void
    {
        $return = FireberryReturn::query()->with('connection')->find($this->returnId);

        if ($return === null || ! $return->isOpen() || $return->connection === null) {
            return;
        }

        // The kill switch pauses write-back; the next completion or a manual
        // retry picks it up when the switch is back on.
        if (! FireberryAvailability::availableForOrg($return->connection->external_org_id)) {
            $this->release(900);

            return;
        }

        // Answers sent from another workspace stay with it: an organization
        // reconnected elsewhere never writes them with its new token. They
        // wait, untouched, in case it reconnects to the workspace they came from.
        if (! FireberryReturn::query()->whereKey($return->id)->visibleTo($return->connection)->exists()) {
            return;
        }

        $client = FireberryClient::forConnection($return->connection);
        if ($client === null) {
            return; // Waits for the card to be opened, or for a token.
        }

        if (! FireberryWriteBack::sentByManager($return->fillLink()->first())) {
            return; // A sender's request: written in the app by whoever opens the card.
        }

        // A component (or another job) holds the claim while it writes.
        $claim = $this->claim($return->id);
        if ($claim === null) {
            $this->release(90);

            return;
        }

        try {
            $this->write($writeBack, $return->refresh(), $client, fn (): bool => $this->holdClaim($return->id, $claim));
        } finally {
            FireberryReturn::query()->whereKey($return->id)->where('claim_token_hash', hash('sha256', $claim))
                ->update(['claim_token_hash' => null, 'claim_expires_at' => null]);
        }
    }

    /** Take the return's claim, unless someone holds it; never on a return that is no longer open. */
    private function claim(int $id): ?string
    {
        $token = Str::random(40);

        return DB::transaction(function () use ($id, $token): ?string {
            $locked = FireberryReturn::query()->lockForUpdate()->find($id);
            if ($locked === null || ! $locked->isOpen() || $locked->claimIsLive()) {
                return null;
            }

            $locked->forceFill([
                'claim_token_hash' => hash('sha256', $token),
                'claim_expires_at' => now()->addSeconds(max(60, (int) config('fireberry.writeback.job_claim_seconds', 300))),
            ])->save();

            return $token;
        });
    }

    /** Extend this job's claim; false when it was lost (it ran out and someone else took the return). */
    private function holdClaim(int $id, string $claim): bool
    {
        return FireberryReturn::query()->whereKey($id)->where('claim_token_hash', hash('sha256', $claim))->update([
            'claim_expires_at' => now()->addSeconds(max(60, (int) config('fireberry.writeback.job_claim_seconds', 300))),
        ]) === 1;
    }

    /** @param  callable(): bool  $holdClaim */
    private function write(FireberryWriteBack $writeBack, FireberryReturn $return, FireberryClient $client, callable $holdClaim): void
    {
        $key = 'fireberry-api:' . $return->connection->id;
        if (! RateLimiter::attempt($key, max(4, (int) config('fireberry.writeback.calls_per_minute', 40)), fn () => true, 60)) {
            $this->release(60);

            return;
        }

        try {
            $writeBack->applyBackground($return, $client, $holdClaim);
            \App\Models\Fireberry\FireberryCredential::query()
                ->where('partner_connection_id', $return->connection->id)
                ->update(['last_used_at' => now()]);
        } catch (FireberryApiException $exception) {
            if ($exception->kind === FireberryApiException::UNAUTHORIZED) {
                $writeBack->credentialFailed($return->connection, 'unauthorized');
                $return->forceFill(['last_error' => 'token_unauthorized'])->save();

                return;
            }

            $return->forceFill(['last_error' => $exception->kind])->save();

            if ($exception->retryable()) {
                $this->release($exception->kind === FireberryApiException::RATE_LIMITED ? 120 : 60);

                return;
            }

            $writeBack->finish($return->fresh());
        }
    }
}
