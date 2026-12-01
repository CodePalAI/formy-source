<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\OAuthProvider;
use App\Http\Requests\Forms\CreatePaymentIntentRequest;
use App\Http\Requests\Forms\GetStripeAccountRequest;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Stripe\Stripe;
use Stripe\PaymentIntent;

class FormPaymentController extends Controller
{
    /**
     * Get the Stripe Connect Account ID for the form's payment block.
     *
     * Handles two cases:
     * 1. Editor Preview: `oauth_provider_id` is provided in the request by an authenticated user.
     * 2. Public Form/Saved: Loads the ID from the form's saved payment block properties.
     *
     * @param GetStripeAccountRequest $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function getAccount(GetStripeAccountRequest $request, Form $form)
    {
        // Disable payment features on self-hosted instances, and on any
        // deployment missing Stripe Connect credentials — without the latter
        // the Stripe SDK is handed a null API key and the failure surfaces as
        // an opaque vendor error rather than a statement about this install.
        if (!stripe_connect_enabled()) {
            return $this->error(['message' => trans('messages.form_payment.self_hosted_unavailable')], 403);
        }
        $provider = null;

        // Case 1: Editor Preview (Validated by GetStripeAccountRequest)
        if ($request->isPreview()) {
            $provider = $request->getPreviewProvider();
            if ($provider === null) {
                // Should not happen if validation passes, but defensively handle
                return $this->error(['message' => trans('messages.form_payment.invalid_stripe_account')], 400);
            }
        }
        // Case 2: Public Form / Loading from Saved Form Data
        else {
            $paymentBlock = collect($form->properties)->first(fn ($prop) => $prop['type'] === 'payment');

            if (!$paymentBlock || !isset($paymentBlock['stripe_account_id'])) {
                // Allow preview by returning a specific, non-blocking error message
                if (Auth::check()) { // Only return this hint to authenticated users (in editor)
                    return $this->error(['message' => trans('messages.form_payment.save_form_first')], 400);
                } else {
                    return $this->error(['message' => trans('messages.form_payment.config_not_found')], 404); // Public error
                }
            }

            // Load provider based on saved ID
            $provider = OAuthProvider::find($paymentBlock['stripe_account_id']);
            if ($provider === null) {
                return $this->error(['message' => trans('messages.form_payment.stripe_account_not_found')], 404);
            }

            // Use the new workspace method to check if the provider belongs to *any* workspace user
            if (!$form->workspace->hasProvider($provider->id)) {
                Log::error('User attempted to use Stripe account not associated with the workspace', [
                    'form_id' => $form->id,
                    'stripe_account_id' => $paymentBlock['stripe_account_id'],
                    'provider_id' => $provider->id,
                    'workspace_id' => $form->workspace_id,
                    'auth_user_id' => Auth::id(), // Keep auth user for logging context
                ]);
                return $this->error(['message' => trans('messages.form_payment.stripe_account_not_in_workspace')], 403);
            }
        }

        // Return the Stripe Connect Account ID
        return $this->success(['stripeAccount' => $provider->provider_user_id]);
    }

    public function createIntent(CreatePaymentIntentRequest $request, Form $form)
    {
        // Disable payment features on self-hosted instances, and on any
        // deployment missing Stripe Connect credentials — without the latter
        // the Stripe SDK is handed a null API key and the failure surfaces as
        // an opaque vendor error rather than a statement about this install.
        if (!stripe_connect_enabled()) {
            return $this->error(['message' => trans('messages.form_payment.self_hosted_unavailable')], 403);
        }

        // Verify form exists and is accessible
        if ($form->workspace === null || $form->visibility !== 'public') {
            Log::warning('Attempt to create payment for invalid form', [
                'form_id' => $form->id
            ]);
            return $this->error(['message' => trans('messages.form_payment.form_not_found')], 404);
        }

        // Get payment block (only one allowed)
        $paymentBlock = collect($form->properties)->first(fn ($prop) => $prop['type'] === 'payment');
        if (!$paymentBlock) {
            Log::warning('Attempt to create payment for form without payment block', [
                'form_id' => $form->id
            ]);
            return $this->error(['message' => trans('messages.form_payment.no_payment_block')]);
        }

        // Get provider
        $provider = OAuthProvider::find($paymentBlock['stripe_account_id']);
        if ($provider === null) {
            Log::error('Failed to find Stripe account', [
                'stripe_account_id' => $paymentBlock['stripe_account_id']
            ]);
            return $this->error(['message' => trans('messages.form_payment.no_stripe_account')]);
        }

        $currency = $request->getNormalizedCurrency($paymentBlock['currency'] ?? null);
        if ($currency === null) {
            Log::warning('Invalid payment currency configuration', [
                'form_id' => $form->id,
                'currency' => $paymentBlock['currency'] ?? null,
            ]);
            return $this->error(['message' => trans('messages.form_payment.invalid_amount')]);
        }

        // Resolve amount from submission data and convert to Stripe minor units.
        $minorAmount = $request->resolveMinorAmount($paymentBlock['amount'], $currency);

        // Validate amount
        if (!is_int($minorAmount) || $minorAmount <= 0) {
            Log::warning('Invalid payment amount', [
                'form_id' => $form->id,
                'minor_amount' => $minorAmount,
                'original_amount' => $paymentBlock['amount']
            ]);
            return $this->error(['message' => trans('messages.form_payment.invalid_amount')]);
        }

        try {
            Log::info('Creating payment intent', [
                'form_id' => $form->id,
                'minor_amount' => $minorAmount,
                'currency' => $currency
            ]);

            Stripe::setApiKey(config('services.stripe.secret'));

            $intent = PaymentIntent::create([
                // Use description from payment block if available, fallback to form title
                'description' => $paymentBlock['description'] ?? ('טופס - ' . $form->title),
                'amount' => $minorAmount,
                'currency' => strtolower($currency),
                'payment_method_types' => ['card'],
                'metadata' => [
                    'form_id' => $form->id,
                    'workspace_id' => $form->workspace_id,
                    'form_name' => $form->title,
                ],
            ], [
                'stripe_account' => $provider->provider_user_id
            ]);

            // Only non-secret identifiers. Logging the PaymentIntent object
            // serialized its `client_secret` verbatim (Stripe objects are
            // JsonSerializable, so Monolog expands them rather than writing a
            // placeholder), and `sentry.php` has breadcrumb log capture on, so
            // the secret rode along into Sentry events too. That secret alone
            // is enough to read the payer's billing details and confirm or
            // cancel the payment from any browser, with no API key.
            Log::info('Payment intent created', [
                'form_id' => $form->id,
                'intent_id' => $intent->id,
            ]);

            if ($intent->id) {
                return $this->success([
                    'intent' => ['id' => $intent->id, 'secret' => $intent->client_secret]
                ]);
            } else {
                return $this->error(['message' => trans('messages.form_payment.create_intent_failed')]);
            }
        } catch (\Stripe\Exception\CardException $e) {
            Log::warning('Failed to create payment intent', [
                'form_id' => $form->id,
                'message' => $e->getMessage()
            ]);
            return $this->error(['message' => trans('messages.form_payment.create_intent_failed')]);
        } catch (\Exception $e) {
            Log::error('Failed to create payment intent', [
                'form_id' => $form->id,
                'error' => $e->getMessage()
            ]);
            return $this->error(['message' => trans('messages.form_payment.init_failed')]);
        }
    }
}
