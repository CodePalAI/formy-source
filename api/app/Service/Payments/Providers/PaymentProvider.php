<?php

namespace App\Service\Payments\Providers;

use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;

/**
 * One payment provider (Cardcom now; Grow or PayPlus later).
 *
 * Nothing outside a provider's own folder knows its field names, response
 * codes or hosts. The rest of Formy works with the value objects here.
 *
 * Providers never decide that a response is paid: they report what the
 * provider said, normalized, and PaymentVerifier checks every fact against
 * what Formy asked for.
 */
interface PaymentProvider
{
    public function key(): string;

    public function capabilities(): ProviderCapabilities;

    /**
     * Normalize what an owner typed into the connect form. Throws
     * InvalidConnectionInputException with a field and a reason when the
     * input cannot be credentials for this provider.
     */
    public function draftFromInput(array $input): ConnectionDraft;

    /** Prove new or changed credentials work, before they are saved. */
    public function checkCredentials(ConnectionDraft $draft): CredentialCheck;

    /** A side-effect-free check of saved credentials, for the daily sweep. */
    public function healthCheck(PaymentConnection $connection): CredentialCheck;

    /**
     * Ask the provider for a hosted payment page. Never retried
     * automatically: creating a page is not idempotent.
     *
     * @throws PaymentProviderException
     */
    public function createCheckout(PaymentConnection $connection, CheckoutRequest $request): CheckoutSession;

    /** What the provider says about a page Formy created. */
    public function fetchResult(PaymentConnection $connection, PaymentAttempt $attempt): ProviderResult;
}
