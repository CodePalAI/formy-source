<?php

namespace App\Http\Controllers\Webhook;

use App\Http\Controllers\Controller;
use App\Jobs\Billing\RemoveWorkspaceGuests;
use App\Models\License;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\NativeEntitlementFreeze;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class AppSumoController extends Controller
{
    public function handle(Request $request)
    {
        $this->validateSignature($request);

        if ($request->test) {
            Log::info('[APPSUMO] test request received', $request->toArray());

            return $this->success([
                'message' => __('messages.webhook.received'),
                'event' => $request->event,
                'success' => true,
            ]);
        }

        // A licence change is an entitlement write: while a re-seal holds the
        // freeze, answer a 503 AppSumo retries rather than half-apply it. The
        // writer fence keeps one in flight from straddling the freeze.
        app(NativeEntitlementFreeze::class)->whileWritable(function () use ($request): void {
            Log::info('[APPSUMO] request received', $request->toArray());

            // Call the right function depending on the event using match()
            match ($request->event) {
                'activate' => $this->handleActivateEvent($request),
                'upgrade', 'downgrade' => $this->handleChangeEvent($request),
                'deactivate' => $this->handleDeactivateEvent($request),
                default => null,
            };
        });

        return $this->success([
            'message' => __('messages.webhook.received'),
            'event' => $request->event,
            'success' => true,
        ]);
    }

    private function handleActivateEvent($request)
    {
        $this->createLicense($request->json()->all());
    }

    private function handleChangeEvent($request)
    {
        $hint = License::where('license_key', $request->prev_license_key)->where('license_provider', 'appsumo')->firstOrFail();
        app(NativeEntitlementChanges::class)->forModel($hint, function () use ($request): void {
            $license = $this->deactivateLicense($request->prev_license_key);
            $this->createLicense(array_merge($request->json()->all(), [
                'user_id' => $license->user_id,
            ]));
        });
    }

    private function handleDeactivateEvent($request)
    {
        $hint = License::where('license_key', $request->license_key)->where('license_provider', 'appsumo')->firstOrFail();
        app(NativeEntitlementChanges::class)->forModel($hint, function () use ($request): void {
            $license = $this->deactivateLicense($request->license_key);
            if ($license->user !== null) {
                RemoveWorkspaceGuests::dispatch($license->user)->afterCommit();
            }
        });
    }

    private function createLicense(array $licenseData): License
    {
        $license = License::firstOrNew([
            'license_key' => $licenseData['license_key'],
            'license_provider' => 'appsumo',
            'status' => License::STATUS_ACTIVE,
        ]);
        $license->meta = $licenseData;
        $license->user_id = $licenseData['user_id'] ?? null;
        $license->save();

        Log::info(
            '[APPSUMO] creating new license',
            [
                'license_key' => $license->license_key,
                'license_id' => $license->id,
            ]
        );

        return $license;
    }

    private function deactivateLicense(string $licenseKey): License
    {
        $license = License::where([
            'license_key' => $licenseKey,
            'license_provider' => 'appsumo',
        ])->lockForUpdate()->firstOrFail();
        $license->update([
            'status' => License::STATUS_INACTIVE,
        ]);
        Log::info('[APPSUMO] De-activating license', [
            'license_key' => $licenseKey,
            'license_id' => $license->id,
        ]);

        return $license;
    }

    private function validateSignature(Request $request)
    {
        $signature = $request->header('x-appsumo-signature');
        $payload = $request->getContent();
        $apiKey = config('services.appsumo.api_key');

        if (!is_string($apiKey) || $apiKey === '' || !$signature) {
            abort(401, trans('messages.webhook.appsumo_invalid_signature'));
        }

        if (!hash_equals(hash_hmac('sha256', $payload, $apiKey), $signature)) {
            abort(401, trans('messages.webhook.appsumo_invalid_signature'));
        }
    }
}
