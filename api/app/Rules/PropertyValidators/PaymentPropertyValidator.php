<?php

namespace App\Rules\PropertyValidators;

use App\Models\OAuthProvider;
use App\Models\Workspace;
use App\Service\Payments\CardcomPaymentBlockValidator;
use App\Service\Payments\PaymentBlock;
use Illuminate\Support\Facades\Log;

/**
 * Validates payment block properties.
 * Only runs validation for properties with type === 'payment'.
 *
 * A block with a `provider` is a Formy payment through the business's own
 * terminal and is validated by CardcomPaymentBlockValidator. One without is
 * the dormant Stripe Connect block, unchanged.
 */
class PaymentPropertyValidator implements PropertyValidatorInterface
{
    public const TYPE = 'payment';
    private ?Workspace $workspace;

    /**
     * Cached stripe currency codes (static to persist across requests)
     */
    private static ?array $stripeCurrencyCodes = null;

    public function __construct(?Workspace $workspace = null)
    {
        $this->workspace = $workspace;
    }

    public function validate(array $property, int $index, array $context): array
    {
        $errors = [];
        $type = $property['type'] ?? null;

        // Early bail - skip all processing for non-payment blocks
        if ($type !== self::TYPE) {
            return $errors;
        }

        // Formy payments: a block with a provider charges through the
        // business's own terminal (Cardcom), not Stripe Connect.
        if (PaymentBlock::isProviderBlock($property)) {
            if (!($context['workspace'] ?? null) instanceof Workspace) {
                // A structural pass with no workspace: FormChatOutputValidator
                // compares a definition before and after an edit. The block is
                // checked in full when the form itself is saved.
                return $errors;
            }

            return app(CardcomPaymentBlockValidator::class)->validate($property, $context);
        }

        // Payment block not allowed if self hosted, or if this deployment has
        // no Stripe Connect credentials. Without the second check the block can
        // be saved onto a form that can never take money: the editor accepts
        // it, the respondent sees a card field, and the PaymentIntent call is
        // the first thing to fail — after they have entered their card.
        if (!stripe_connect_enabled()) {
            $errors['type'] = trans('validation.payment.unsupported');
            return $errors;
        }

        // Only one payment block allowed (check against all properties)
        $properties = $context['properties'] ?? [];
        $paymentBlockCount = 0;
        foreach ($properties as $prop) {
            if (($prop['type'] ?? null) === 'payment') {
                $paymentBlockCount++;
            }
        }

        if ($paymentBlockCount > 1) {
            $errors['type'] = trans('validation.payment.unsupported');
            return $errors;
        }

        // Amount validation - allow numeric value >= 1 or string with mention
        $amount = $property['amount'] ?? null;
        $isValidAmount = false;

        if (is_numeric($amount) && (float) $amount >= 1) {
            $isValidAmount = true;
        } elseif (is_string($amount)) {
            $normalizedAmount = str_replace(',', '', trim($amount));
            if ($normalizedAmount !== '' && is_numeric($normalizedAmount) && (float) $normalizedAmount >= 1) {
                $isValidAmount = true;
            } elseif (preg_match('/mention[-\w]*=/', $amount) || preg_match('/\{[a-zA-Z0-9_-]+\}/', $amount)) {
                // Amount contains a dynamic reference - resolved at runtime.
                $isValidAmount = true;
            }
        }

        if (!$isValidAmount) {
            $errors['amount'] = trans('validation.payment.amount_min', ['min' => 1]);
            return $errors;
        }

        // Currency validation (lazy-load and cache currency codes)
        if (self::$stripeCurrencyCodes === null) {
            $stripeCurrencies = json_decode(file_get_contents(resource_path('data/stripe_currencies.json')), true);
            self::$stripeCurrencyCodes = array_column($stripeCurrencies, 'code');
        }

        if (!isset($property['currency']) || !in_array(strtoupper($property['currency']), self::$stripeCurrencyCodes)) {
            $errors['currency'] = trans('validation.payment.currency_invalid');
            return $errors;
        }

        // Stripe account validation
        if (!isset($property['stripe_account_id']) || empty($property['stripe_account_id'])) {
            $errors['stripe_account_id'] = trans('validation.payment.stripe_account_required');
            return $errors;
        }

        try {
            $provider = OAuthProvider::find($property['stripe_account_id']);
            if ($provider === null) {
                $errors['stripe_account_id'] = trans('validation.payment.stripe_account_invalid');
                return $errors;
            }

            // Check if the provider is associated with the workspace (if workspace is provided)
            if ($this->workspace && !$this->workspace->hasProvider($provider->id)) {
                Log::error('Attempted to use Stripe account not associated with the workspace', [
                    'stripe_account_id' => $property['stripe_account_id'],
                    'provider_id' => $provider->id,
                    'workspace_id' => $this->workspace->id,
                ]);
                $errors['stripe_account_id'] = trans('validation.payment.stripe_account_invalid');
                return $errors;
            }
        } catch (\Exception $e) {
            Log::error('Failed to validate Stripe account', [
                'error' => $e->getMessage(),
                'account_id' => $property['stripe_account_id']
            ]);
            $errors['stripe_account_id'] = trans('validation.payment.stripe_account_invalid');
            return $errors;
        }

        return $errors;
    }
}
