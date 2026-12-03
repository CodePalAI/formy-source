<?php

return [

    'production' => [
        'lite' => [
            'product_id' => env('PADDLE_PROD_LITE_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_PROD_LITE_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_PROD_LITE_PRICE_YEARLY'),
            ],
        ],

        'basic' => [
            'product_id' => env('PADDLE_PROD_BASIC_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_PROD_BASIC_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_PROD_BASIC_PRICE_YEARLY'),
            ],
        ],

        'pro' => [
            'product_id' => env('PADDLE_PROD_PRO_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_PROD_PRO_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_PROD_PRO_PRICE_YEARLY'),
            ],
        ],

        // Legacy single-tier "Pro" product (pre-2026 unlimited plan). Retained so
        // existing subscribers keep full access by mapping to the Unlimited tier.
        // Defaults to the old PADDLE_PROD_DEFAULT_PRODUCT_ID so live deployments
        // grandfather automatically without setting a new variable.
        'legacy_default' => [
            'product_id' => env('PADDLE_PROD_LEGACY_DEFAULT_PRODUCT_ID', env('PADDLE_PROD_DEFAULT_PRODUCT_ID')),
        ],

        'extra_user' => [
            'product_id' => env('PADDLE_PROD_EXTRA_USER_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_PROD_EXTRA_USER_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_PROD_EXTRA_USER_PRICE_YEARLY'),
            ],
        ],
    ],

    'test' => [
        'lite' => [
            'product_id' => env('PADDLE_TEST_LITE_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_TEST_LITE_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_TEST_LITE_PRICE_YEARLY'),
            ],
        ],

        'basic' => [
            'product_id' => env('PADDLE_TEST_BASIC_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_TEST_BASIC_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_TEST_BASIC_PRICE_YEARLY'),
            ],
        ],

        'pro' => [
            'product_id' => env('PADDLE_TEST_PRO_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_TEST_PRO_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_TEST_PRO_PRICE_YEARLY'),
            ],
        ],

        'legacy_default' => [
            'product_id' => env('PADDLE_TEST_LEGACY_DEFAULT_PRODUCT_ID', env('PADDLE_TEST_DEFAULT_PRODUCT_ID')),
        ],

        'extra_user' => [
            'product_id' => env('PADDLE_TEST_EXTRA_USER_PRODUCT_ID'),
            'pricing' => [
                'monthly' => env('PADDLE_TEST_EXTRA_USER_PRICE_MONTHLY'),
                'yearly' => env('PADDLE_TEST_EXTRA_USER_PRICE_YEARLY'),
            ],
        ],
    ],

    /*
    | The free trial a first-time buyer is offered at checkout: a copy of each
    | plan price above with a Paddle `trial_period`, card required, created by
    | scripts/paddle/create-trial-prices.py.
    |
    | Kept out of the `production` / `test` blocks on purpose. The native
    | entitlement manifest fingerprints those blocks, and a change there
    | invalidates the sealed entitlement epoch until an operator re-seals it
    | (see config/formy.php, `plan_trial`). These ids decide which price a
    | checkout opens with, not how an entitlement is computed.
    |
    | A subscription started on a trial price keeps that price id for life, so
    | once an id has been used it must stay here: the app recognises plans by
    | these ids. To stop offering the trial, set PADDLE_TRIAL_OFFER_ENABLED to
    | false instead. A plan and cycle with no id sells without a trial.
    | `trial_days` must match the prices' trial period; the app promises it in
    | copy.
    */
    'trial_prices' => [
        'production' => [
            'lite' => ['monthly' => env('PADDLE_PROD_LITE_PRICE_MONTHLY_TRIAL'), 'yearly' => env('PADDLE_PROD_LITE_PRICE_YEARLY_TRIAL')],
            'basic' => ['monthly' => env('PADDLE_PROD_BASIC_PRICE_MONTHLY_TRIAL'), 'yearly' => env('PADDLE_PROD_BASIC_PRICE_YEARLY_TRIAL')],
            'pro' => ['monthly' => env('PADDLE_PROD_PRO_PRICE_MONTHLY_TRIAL'), 'yearly' => env('PADDLE_PROD_PRO_PRICE_YEARLY_TRIAL')],
        ],
        'test' => [
            'lite' => ['monthly' => env('PADDLE_TEST_LITE_PRICE_MONTHLY_TRIAL'), 'yearly' => env('PADDLE_TEST_LITE_PRICE_YEARLY_TRIAL')],
            'basic' => ['monthly' => env('PADDLE_TEST_BASIC_PRICE_MONTHLY_TRIAL'), 'yearly' => env('PADDLE_TEST_BASIC_PRICE_YEARLY_TRIAL')],
            'pro' => ['monthly' => env('PADDLE_TEST_PRO_PRICE_MONTHLY_TRIAL'), 'yearly' => env('PADDLE_TEST_PRO_PRICE_YEARLY_TRIAL')],
        ],
    ],
    'trial_offer_enabled' => (bool) env('PADDLE_TRIAL_OFFER_ENABLED', true),
    'trial_days' => (int) env('PADDLE_TRIAL_DAYS', 14),

    /*
    | Paddle "Discount" id (created in Paddle Dashboard → Catalog → Discounts).
    | Used by admin moderation tooling for nonprofit / student promos.
    */
    'discount_id' => env('PADDLE_DISCOUNT_ID'),

    /*
    | Partner member discounts (docs/growth/partner-program.md, "Partner
    | discounts"), keyed by the partner's `partner_<code>`.
    |
    | A checkout for an account credited to the partner opens on a server-made
    | transaction carrying the discount for the chosen interval, and the
    | partner statement credits any account whose payments used one of these
    | discounts. `percent` and `payments` mirror the Paddle discount (amount and
    | maximum_recurring_intervals) for the copy shown before Paddle's own
    | totals; change them together. An empty id switches that side off.
    */
    'partner_discounts' => [
        'partner_forum_cpa' => [
            'name' => ['he' => 'פורום רואי חשבון', 'en' => 'Forum CPA'],
            'monthly' => [
                'discount_id' => env('PADDLE_PARTNER_FORUM_CPA_DISCOUNT_MONTHLY'),
                'percent' => 30,
                'payments' => 4,
            ],
            'yearly' => [
                'discount_id' => env('PADDLE_PARTNER_FORUM_CPA_DISCOUNT_YEARLY'),
                'percent' => 10,
                'payments' => 1,
            ],
        ],
    ],
];
