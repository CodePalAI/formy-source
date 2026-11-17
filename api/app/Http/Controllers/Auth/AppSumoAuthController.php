<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\License;
use App\Models\User;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Foundation\Auth\AuthenticatesUsers;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class AppSumoAuthController extends Controller
{
    use AuthenticatesUsers;

    public function handleCallback(Request $request)
    {
        if (! $code = $request->code) {
            return response()->json(['message' => __('messages.webhook.health_ok')], 200);
        }
        $accessToken = $this->retrieveAccessToken($code);
        $license = $this->fetchOrCreateLicense($accessToken);

        // If user connected, attach license
        if (Auth::check()) {
            return $this->attachLicense($license);
        }

        // otherwise start login flow by passing the encrypted license key id
        if (is_null($license->user_id)) {
            return redirect(front_url('/register?appsumo_license='.encrypt($license->id)));
        }

        return redirect(front_url('/register?appsumo_error=1'));
    }

    private function retrieveAccessToken(string $requestCode): string
    {
        return Http::withHeaders([
            'Content-type' => 'application/json',
        ])->post('https://appsumo.com/openid/token/', [
            'grant_type' => 'authorization_code',
            'code' => $requestCode,
            'redirect_uri' => route('appsumo.callback'),
            'client_id' => config('services.appsumo.client_id'),
            'client_secret' => config('services.appsumo.client_secret'),
        ])->throw()->json('access_token');
    }

    private function fetchOrCreateLicense(string $accessToken): License
    {
        // Fetch license from API
        $licenseKey = Http::get('https://appsumo.com/openid/license_key/?access_token='.$accessToken)
            ->throw()
            ->json('license_key');

        // Fetch or create license model
        $license = License::where('license_provider', 'appsumo')->where('license_key', $licenseKey)->first();
        if (! $license) {
            $licenseData = Http::withHeaders([
                'X-AppSumo-Licensing-Key' => config('services.appsumo.api_key'),
            ])->get('https://api.licensing.appsumo.com/v2/licenses/'.$licenseKey)->json();

            // Create new license
            $license = License::create([
                'license_key' => $licenseKey,
                'license_provider' => 'appsumo',
                'status' => $licenseData['status'] === 'active' ? License::STATUS_ACTIVE : License::STATUS_INACTIVE,
                'meta' => $licenseData,
            ]);
        }

        return $license;
    }

    private function attachLicense(License $license)
    {
        if (! Auth::check()) {
            throw new AuthenticationException(trans('messages.auth.appsumo_user_not_authenticated'));
        }

        $userId = (int) Auth::id();
        $attached = app(NativeEntitlementChanges::class)->run([$userId], [], function () use ($license, $userId): bool {
            $current = License::whereKey($license->id)->whereNull('user_id')->lockForUpdate()->first();
            if ($current === null) {
                return false;
            }
            $current->user_id = $userId;
            $current->save();

            return true;
        });

        return redirect(front_url($attached ? '/home?appsumo_connect=1' : '/home?appsumo_error=1'));
    }

    /**
     * Returns null when no license was supplied, true when it was attached, and
     * false when the supplied link was unreadable, stale, or already claimed.
     */
    public static function registerWithLicense(User $user, ?string $licenseHash): ?bool
    {
        if (! $licenseHash) {
            return null;
        }

        // `$licenseHash` arrives straight from the registration request, and
        // `decrypt()` throws on anything it did not produce. A truncated or
        // stale optional license link should not destroy an otherwise valid
        // sign-up transaction, so report it as "not attached" and log it.
        try {
            $licenseId = decrypt($licenseHash);
        } catch (DecryptException $exception) {
            Log::warning('Discarded an unreadable AppSumo license at registration', [
                'user_id' => $user->id,
            ]);

            return false;
        }

        // Registration calls this inside its account-creation transaction.
        // Locking prevents two concurrent sign-ups with the same link from both
        // seeing an unattached license and letting the last writer steal it.
        return app(NativeEntitlementChanges::class)->run([$user->id], [], function () use ($licenseId, $user): bool {
            $license = License::query()->whereNull('user_id')->lockForUpdate()->find($licenseId);
            if ($license === null) {
                return false;
            }
            $license->user_id = $user->id;
            $license->save();

            return true;
        });
    }
}
