<?php

namespace App\Http\Controllers;

use App\Models\Billing\ProGrantOffer;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Plans\PlanPolicy;

/**
 * Public, token-based endpoints that let a user view and accept a free plan
 * offer created for them by a moderator. No authentication is required — the
 * unguessable offer token is the credential.
 */
class ProGrantOfferController extends Controller
{
    /**
     * Return the offer's public details so the accept page can render its
     * current state (pending / accepted / expired / not found).
     */
    public function show(string $token)
    {
        $offer = ProGrantOffer::where('token', $token)->first();

        if (! $offer) {
            return $this->error(['message' => trans('messages.pro_offer.not_found')], 404);
        }

        // Lazily mark an overdue pending offer as expired so the page reflects
        // reality even before the daily command runs.
        if ($offer->status === ProGrantOffer::STATUS_PENDING && ! $offer->isAcceptable()) {
            $offer->forceFill(['status' => ProGrantOffer::STATUS_EXPIRED])->save();
        }

        return $this->success(['offer' => $this->present($offer)]);
    }

    /**
     * Accept the offer: activate the free Pro subscription.
     */
    public function accept(string $token, AdminSubscriptionService $service)
    {
        $offer = ProGrantOffer::where('token', $token)->first();

        if (! $offer) {
            return $this->error(['message' => trans('messages.pro_offer.not_found')], 404);
        }

        if ($offer->status === ProGrantOffer::STATUS_ACCEPTED) {
            return $this->success([
                'message' => trans('messages.pro_offer.already_accepted'),
                'offer' => $this->present($offer),
            ]);
        }

        $offer = $service->acceptOffer($offer);
        if ($offer->status !== ProGrantOffer::STATUS_ACCEPTED) {
            return $this->error([
                'message' => trans('messages.pro_offer.expired'),
                'offer' => $this->present($offer),
            ], 410);
        }

        return $this->success([
            'message' => trans('messages.pro_offer.accepted', [
                'plan' => PlanPolicy::tierLabel($offer->tier()),
                'duration' => $offer->duration()->label(),
                'date' => $offer->access_ends_at?->isoFormat('LL'),
            ]),
            'offer' => $this->present($offer),
        ]);
    }

    private function present(ProGrantOffer $offer): array
    {
        return [
            'status' => $offer->status,
            'tier' => $offer->tier(),
            'plan_name' => PlanPolicy::tierLabel($offer->tier()),
            'duration_label' => $offer->duration()->label(),
            'duration_amount' => $offer->duration()->amount,
            'duration_unit' => $offer->duration()->unit,
            'number_of_days' => $offer->number_of_days,
            'offer_expires_at' => $offer->offer_expires_at?->toIso8601String(),
            'access_ends_at' => $offer->access_ends_at?->toIso8601String(),
            'user_name' => $offer->user?->name,
            'app_name' => config('app.name'),
        ];
    }
}
