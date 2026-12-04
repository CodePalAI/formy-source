<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use SensitiveParameter;

/**
 * Opening Formy from inside CashCow: a signed_request in, a store and a
 * settings-page session out.
 *
 * This is also the only place an account token enters Formy, and every launch
 * carries the current one, so opening the app is how a rotated or re-issued
 * token is picked up and how a store that lost access gets it back.
 */
final class CashCowLauncher
{
    public function __construct(
        private readonly CashCowSignedRequest $signedRequest,
        private readonly CashCowApi $api,
        private readonly CashCowSessionTokens $sessions,
    ) {}

    public static function make(): self
    {
        return new self(
            CashCowSignedRequest::fromConfig(),
            app(CashCowApi::class),
            CashCowSessionTokens::fromConfig(),
        );
    }

    /**
     * @return array{store: CashCowStore, session: array{token: string, expires_at: int}}
     *
     * @throws InvalidSignedRequestException
     * @throws CashCowApiException
     * @throws CashCowLaunchRefusedException
     */
    public function launch(#[SensitiveParameter] string $signedRequest): array
    {
        $payload = $this->signedRequest->decode($signedRequest);
        $fingerprint = $payload->tokenFingerprint();

        $known = CashCowStore::query()->where('account_token_fingerprint', $fingerprint)->first();

        $store = $this->needsAccountRefresh($known)
            ? $this->refresh($payload)
            : $this->touch($known);

        if (! CashCowAvailability::storeAllowed((int) $store->cashcow_store_id)) {
            Log::info('cashcow.launch.refused', ['store_id' => $store->id, 'reason' => 'not_allowlisted']);

            throw new CashCowLaunchRefusedException('not_allowlisted');
        }

        Log::info('cashcow.launch.accepted', [
            'store_id' => $store->id,
            'cashcow_store_id' => $store->cashcow_store_id,
            'linked' => $store->isLinked(),
            'device' => $payload->device,
        ]);

        return ['store' => $store, 'session' => $this->sessions->mint($store)];
    }

    private function needsAccountRefresh(?CashCowStore $store): bool
    {
        if ($store === null || $store->account_refreshed_at === null) {
            return true;
        }

        if ($store->status === CashCowStore::STATUS_ACCESS_LOST) {
            return true;
        }

        $refreshAfter = max(60, (int) config('cashcow.account_refresh_after_seconds', 21600));

        return $store->account_refreshed_at->lt(now()->subSeconds($refreshAfter));
    }

    private function touch(CashCowStore $store): CashCowStore
    {
        $store->forceFill(['last_launch_at' => now()])->save();

        return $store;
    }

    private function refresh(CashCowLaunchPayload $payload): CashCowStore
    {
        $account = $this->api->accountInfo($payload->accountToken);

        return DB::transaction(function () use ($account, $payload): CashCowStore {
            /** @var CashCowStore $store */
            $store = CashCowStore::query()
                ->where('cashcow_store_id', $account->storeId)
                ->lockForUpdate()
                ->first() ?? new CashCowStore(['cashcow_store_id' => $account->storeId]);

            $store->fill([
                'cashcow_account_id' => $account->accountId,
                'name' => $account->companyName ?? $store->name,
                'owner_name' => $account->ownerName() ?? $store->owner_name,
                'owner_email' => $account->email ?? $store->owner_email,
                'store_urls' => $account->storeUrls !== [] ? $account->storeUrls : $store->store_urls,
                'account_token' => $payload->accountToken,
                'account_token_fingerprint' => $payload->tokenFingerprint(),
                'permissions' => implode(',', $payload->permissions),
                'account_refreshed_at' => now(),
                'last_launch_at' => now(),
            ]);

            if ($store->status !== CashCowStore::STATUS_ACTIVE) {
                $store->status = CashCowStore::STATUS_ACTIVE;
                $store->access_lost_at = null;
            }

            $store->save();

            return $store;
        });
    }
}
