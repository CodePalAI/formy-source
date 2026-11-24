<?php

namespace App\Service\Audit;

use App\Http\Controllers\SubscriptionController;
use App\Http\Requests\Audit\TrackAuditEventRequest;
use App\Service\Revenue\RevenueMetricsReport;
use Illuminate\Support\Facades\Auth;
use Tymon\JWTAuth\Exceptions\JWTException;

class CheckoutEvidencePolicy
{
    public const CONTRACT = 'checkout-evidence-v1';

    public const EVENTS = [
        'pricing.viewed', 'checkout.plan_selected', 'checkout.open_requested',
        'checkout.opened', 'checkout.failed', 'checkout.closed',
        'checkout.completion_reported', 'checkout.return_viewed',
    ];

    public const FLOWS = ['new_subscription', 'new_subscription_recovery', 'payment_method_update', 'recovery_unknown'];

    public static function properties(array $input): array
    {
        $properties = ['checkout_contract' => self::CONTRACT];
        $values = [
            'provider' => ['paddle'],
            'flow' => self::FLOWS,
            'plan_family' => SubscriptionController::PLAN_FAMILIES,
            'billing_interval' => SubscriptionController::SUBSCRIPTION_PLANS,
            'source_surface' => [...SubscriptionController::CHECKOUT_SOURCE_SURFACES, 'checkout_recovery'],
            'gate' => [...SubscriptionController::CHECKOUT_GATES, 'paddle_recovery_email'],
            'stage' => ['bootstrap', 'sdk', 'payment'],
            'reason' => ['bootstrap_failed', 'invalid_plan', 'load_failed', 'provider_error', 'payment_failed', 'timeout'],
            'return_status' => ['success', 'error'],
        ];
        foreach ($values as $key => $allowed) {
            if (in_array($input[$key] ?? null, $allowed, true)) {
                $properties[$key] = $input[$key];
            }
        }
        foreach ([
            'attempt_id' => '/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',
            'transaction_id' => '/^txn_[a-z0-9]{26}$/D',
        ] as $key => $pattern) {
            if (is_string($input[$key] ?? null) && preg_match($pattern, $input[$key])) {
                $properties[$key] = $input[$key];
            }
        }

        return $properties;
    }

    public function resolve(TrackAuditEventRequest $request): ?array
    {
        $input = $request->validated('properties') ?? [];
        if (($input['checkout_contract'] ?? null) !== self::CONTRACT) {
            return null;
        }
        $properties = self::properties($input);
        if (!isset($properties['attempt_id'])) {
            return null;
        }
        $event = $request->validated('event');
        if (!in_array($event, ['pricing.viewed', 'checkout.return_viewed'], true)
            && ($properties['provider'] ?? null) !== 'paddle') {
            return null;
        }
        $paths = match ($event) {
            'pricing.viewed' => ['/pricing'],
            'checkout.plan_selected' => ['/', '/home', '/pricing', '/settings/billing'],
            'checkout.return_viewed' => ['/subscriptions/success', '/subscriptions/error'],
            default => ['/redirect/checkout'],
        };
        $path = $request->validated('path');
        if (!in_array($path, $paths, true) || $request->validated('url') !== $path) {
            return null;
        }
        $user = $request->user();
        if ($user && !app(RevenueMetricsReport::class)->eligibleUsers()->whereKey($user->getKey())->exists()) {
            return null;
        }
        if ($request->bearerToken()) {
            if (!$user) {
                return null;
            }
            try {
                $claims = Auth::guard('api')->payload();
                if ($claims->get('impersonating') || $claims->get('admin_impersonating')) {
                    return null;
                }
            } catch (JWTException) {
                return null;
            }
        }

        return [
            'path' => $path,
            'properties' => $properties,
            'reported_by' => 'client',
        ];
    }
}
