<?php

namespace App\Service\Billing;

/**
 * The one link every failed-payment surface hands out: the dunning emails, the
 * fallback notification and the in-app banner.
 *
 * It points at our own redirect page rather than a Paddle-hosted URL, because
 * Paddle's portal links expire and a dunning email is often read days later.
 * The page mints a fresh portal session on arrival and, through `intent`, asks
 * for the payment-method deep link instead of the portal overview.
 */
final class PaymentMethodUpdateLink
{
    public const INTENT = 'payment_method';

    public const PATH = '/redirect/billing-portal?intent=' . self::INTENT;

    public static function url(): string
    {
        return front_url(self::PATH);
    }
}
