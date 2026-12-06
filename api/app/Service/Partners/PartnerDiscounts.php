<?php

namespace App\Service\Partners;

use App\Models\User;
use App\Service\Acquisition\SignupRefAttribution;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Billing\DiscountEligibility;

/**
 * A partner's member discount (`pricing.partner_discounts`), as Formy applies
 * and credits it. See docs/growth/partner-program.md, "Partner discounts".
 *
 * - **At checkout.** An account credited to a partner that has a discount
 *   opens its first subscription's checkout on a transaction the server
 *   creates with the discount for the chosen interval
 *   ({@see \App\Http\Controllers\SubscriptionController::checkoutBootstrap()}).
 *   The browser is never given the discount id.
 * - **Which partner.** The account's own `signup_ref` when it names a partner
 *   (that partner's discount, or none if it has none), otherwise the partner
 *   link kept in the visitor's tab. The discount and the commission therefore
 *   always name the same partner.
 * - **Precedence.** An approved nonprofit/student discount wins: half off
 *   every charge beats every partner offer, and Paddle takes one discount per
 *   transaction.
 * - **First purchase only.** An account that ever held a Paddle subscription
 *   is not offered it again: "the first payments" happen once.
 * - **Credit.** {@see PartnerStatement} credits an account whose payments used
 *   one of these discounts to its partner, unless its `signup_ref` names a
 *   partner already.
 *
 * With no valid discount id configured, nothing here offers or credits
 * anything.
 */
final class PartnerDiscounts
{
    public const INTERVALS = ['monthly', 'yearly'];

    public const ID_PATTERN = '/^dsc_[a-z0-9]{26}$/D';

    public function __construct(private readonly DiscountEligibility $eligibility)
    {
    }

    /**
     * The usable configuration: canonical `partner_` codes with at least one
     * interval whose discount id, percent and payment count are valid.
     *
     * @return array<string, array{name: array{he: string, en: string}, monthly: ?array{discount_id: string, percent: int, payments: int}, yearly: ?array{discount_id: string, percent: int, payments: int}}>
     */
    public static function configured(): array
    {
        $configured = [];
        foreach ((array) config('pricing.partner_discounts', []) as $code => $entry) {
            if (!self::isPartnerRef($code) || !is_array($entry)) {
                continue;
            }
            $sides = [];
            foreach (self::INTERVALS as $interval) {
                $sides[$interval] = self::side($entry[$interval] ?? null);
            }
            if (array_filter($sides) === []) {
                continue;
            }
            $name = is_array($entry['name'] ?? null) ? $entry['name'] : [];
            $he = is_string($name['he'] ?? null) && $name['he'] !== '' ? $name['he'] : $code;
            $configured[$code] = [
                'name' => ['he' => $he, 'en' => is_string($name['en'] ?? null) && $name['en'] !== '' ? $name['en'] : $he],
            ] + $sides;
        }

        return $configured;
    }

    /**
     * Every configured discount id, with the partner it credits.
     *
     * @return array<string, string>
     */
    public static function partnersByDiscountId(): array
    {
        $map = [];
        foreach (self::configured() as $code => $entry) {
            foreach (self::INTERVALS as $interval) {
                if ($entry[$interval] !== null) {
                    $map[$entry[$interval]['discount_id']] ??= $code;
                }
            }
        }

        return $map;
    }

    public static function isPartnerRef(mixed $ref): bool
    {
        return is_string($ref)
            && str_starts_with($ref, PartnerStatement::PREFIX)
            && SignupRefAttribution::canonical($ref) === $ref;
    }

    /**
     * The partner a checkout for this account is for: its own partner
     * `signup_ref`, otherwise the partner link from its tab.
     */
    public static function partnerFor(User $user, mixed $tabRef): ?string
    {
        if (self::isPartnerRef($user->signup_ref)) {
            return $user->signup_ref;
        }
        $tabRef = SignupRefAttribution::canonical($tabRef);

        return self::isPartnerRef($tabRef) ? $tabRef : null;
    }

    /**
     * What the plan modal tells this account before checkout, or null when no
     * partner discount would apply. Never includes a discount id.
     *
     * @return array{partner_code: string, name: array{he: string, en: string}, monthly: ?array{percent: int, payments: int}, yearly: ?array{percent: int, payments: int}}|null
     */
    public function offerFor(User $user, mixed $tabRef): ?array
    {
        $entry = $this->entryFor($user, $tabRef);
        if ($entry === null || $this->eligibility->checkoutDiscountFor($user) !== null) {
            return null;
        }
        [$code, $config] = $entry;
        $public = fn (?array $side) => $side === null ? null : ['percent' => $side['percent'], 'payments' => $side['payments']];

        return [
            'partner_code' => $code,
            'name' => $config['name'],
            'monthly' => $public($config['monthly']),
            'yearly' => $public($config['yearly']),
        ];
    }

    /**
     * The partner discount a checkout opens with, or null for list price. The
     * caller checks the nonprofit/student discount first; it wins.
     *
     * @return array{id: string, percent: int, payments: int, interval: string, partner_code: string, name: array{he: string, en: string}}|null
     */
    public function checkoutDiscountFor(User $user, string $interval, mixed $tabRef): ?array
    {
        $entry = $this->entryFor($user, $tabRef);
        if ($entry === null || !in_array($interval, self::INTERVALS, true)) {
            return null;
        }
        [$code, $config] = $entry;
        $side = $config[$interval];
        if ($side === null) {
            return null;
        }

        return [
            'id' => $side['discount_id'],
            'percent' => $side['percent'],
            'payments' => $side['payments'],
            'interval' => $interval,
            'partner_code' => $code,
            'name' => $config['name'],
        ];
    }

    /**
     * Whether this account may still get a first-purchase discount: it never
     * held a Paddle subscription. A staff-granted (manual) plan does not count.
     */
    public static function firstPurchase(User $user): bool
    {
        return !$user->subscriptions()
            ->where('paddle_id', 'not like', AdminSubscriptionService::MANUAL_PREFIX.'%')
            ->exists();
    }

    /**
     * @return array{0: string, 1: array}|null
     */
    private function entryFor(User $user, mixed $tabRef): ?array
    {
        if (!pricing_enabled()) {
            return null;
        }
        $configured = self::configured();
        if ($configured === []) {
            return null;
        }
        $code = self::partnerFor($user, $tabRef);
        if ($code === null || !isset($configured[$code]) || !self::firstPurchase($user)) {
            return null;
        }

        return [$code, $configured[$code]];
    }

    /**
     * @return array{discount_id: string, percent: int, payments: int}|null
     */
    private static function side(mixed $side): ?array
    {
        if (!is_array($side)) {
            return null;
        }
        $id = is_string($side['discount_id'] ?? null) ? trim($side['discount_id']) : '';
        $percent = filter_var($side['percent'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 99]]);
        $payments = filter_var($side['payments'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 120]]);
        if (preg_match(self::ID_PATTERN, $id) !== 1 || $percent === false || $payments === false) {
            return null;
        }

        return ['discount_id' => $id, 'percent' => $percent, 'payments' => $payments];
    }
}
