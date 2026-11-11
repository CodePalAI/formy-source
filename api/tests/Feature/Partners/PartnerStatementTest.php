<?php

use App\Models\User;
use App\Service\Partners\PartnerStatement;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Laravel\Paddle\Transaction;

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-12-15T10:00:00+02:00'));
    config(['cashier.api_key' => 'pdl_sdbx_apikey_fixture', 'cashier.sandbox' => true]);
});

function partnerAccount(?string $ref, string $created, array $attributes = []): User
{
    return User::factory()->create([
        'email' => Str::uuid().'@business-fixture.invalid', 'created_at' => $created, 'signup_ref' => $ref,
        ...$attributes,
    ]);
}

function partnerPayment(User $user, string $billed, string $total, string $tax, string $currency = 'ILS'): Transaction
{
    return Transaction::query()->create([
        'billable_type' => $user->getMorphClass(), 'billable_id' => $user->getKey(),
        'paddle_id' => 'txn_'.Str::lower(Str::random(26)), 'status' => 'completed',
        'total' => $total, 'tax' => $tax, 'currency' => $currency, 'billed_at' => $billed, 'created_at' => $billed,
    ]);
}

function partnerAdjustment(Transaction $transaction, string $action, string $status, string $updated, string $total, string $tax): array
{
    return [
        'id' => 'adj_'.Str::lower(Str::random(26)), 'action' => $action, 'type' => 'full', 'status' => $status,
        'transaction_id' => $transaction->paddle_id, 'currency_code' => 'ILS',
        'totals' => ['subtotal' => (string) ((int) $total - (int) $tax), 'tax' => $tax, 'total' => $total, 'currency_code' => 'ILS'],
        'created_at' => $updated, 'updated_at' => $updated,
    ];
}

/**
 * partner_alpha: a1 pays ₪100 + VAT in October, November and December; a2
 * pays ₪1,000 + VAT in November and gets it all back on 3 December.
 * partner_beta: b1 signed up in September 2024, so only its August 2026
 * payment is inside the 24 months; b2 is blocked and b3 is an internal test
 * account, so both are excluded.
 */
function partnerFixture(bool $fakePaddle = true): array
{
    $a1 = partnerAccount('partner_alpha', '2026-10-05 08:00:00');
    $a2 = partnerAccount('partner_alpha', '2026-11-10 08:00:00');
    $b1 = partnerAccount('partner_beta', '2024-09-01 08:00:00');
    partnerAccount('partner_beta', '2026-11-02 08:00:00', ['blocked_at' => '2026-11-03 08:00:00']);
    partnerAccount('partner_beta', '2026-11-04 08:00:00', ['email' => 'qa@example.test']);
    $other = partnerAccount('home_hero', '2026-10-01 08:00:00');
    partnerPayment($other, '2026-11-01 09:00:00', '118000', '18000');

    partnerPayment($a1, '2026-10-05 09:00:00', '11800', '1800');
    partnerPayment($a1, '2026-11-05 09:00:00', '11800', '1800');
    partnerPayment($a1, '2026-12-05 09:00:00', '11800', '1800');
    partnerPayment($a1, '2026-11-06 09:00:00', '2900', '0', 'USD');
    $refunded = partnerPayment($a2, '2026-11-10 09:00:00', '118000', '18000');
    partnerPayment($b1, '2026-08-15 09:00:00', '11800', '1800');
    partnerPayment($b1, '2026-11-15 09:00:00', '11800', '1800');

    if (!$fakePaddle) {
        return compact('a1', 'a2', 'b1', 'refunded');
    }
    Http::fake(['sandbox-api.paddle.com/adjustments*' => Http::response([
        'data' => [
            partnerAdjustment($refunded, 'refund', 'approved', '2026-12-03T10:00:00Z', '118000', '18000'),
            partnerAdjustment($refunded, 'refund', 'pending_approval', '2026-12-04T10:00:00Z', '11800', '1800'),
            partnerAdjustment($refunded, 'refund', 'rejected', '2026-11-20T10:00:00Z', '11800', '1800'),
            partnerAdjustment($refunded, 'chargeback_reverse', 'approved', '2026-11-21T10:00:00Z', '11800', '1800'),
        ],
        'meta' => ['pagination' => ['per_page' => 50, 'has_more' => false]],
    ])]);

    return compact('a1', 'a2', 'b1', 'refunded');
}

function partnerStatement(string $month): array
{
    return app(PartnerStatement::class)->report(PartnerStatement::month($month));
}

it('pays 20% of payments net of VAT, carries balances under ₪200 and pays them once they reach it', function () {
    $fixture = partnerFixture();
    $report = partnerStatement('2026-11');

    expect($report)->toMatchArray([
        'contract' => PartnerStatement::CONTRACT, 'month' => '2026-11', 'month_complete' => true,
        'period_from' => '2026-11-01T00:00:00+02:00', 'period_to_exclusive' => '2026-12-01T00:00:00+02:00',
        'currency' => 'ILS', 'unit' => 'minor',
    ])
        ->and($report['refunds'])->toMatchArray(['status' => 'checked', 'reason' => null])
        ->and(array_column($report['partners'], 'partner_code'))->toBe(['partner_alpha', 'partner_beta']);

    [$alpha, $beta] = $report['partners'];
    expect($alpha)->toMatchArray([
        'signups_in_month' => 1, 'signups_to_date' => 2, 'excluded_accounts' => 0,
        'paying_accounts_in_month' => 2, 'paying_accounts_to_date' => 2,
        'payments_in_month' => 110000, 'payments_to_date' => 120000,
        // The refund is approved on 3 December, so November still pays on it.
        'refunds_in_month' => 0, 'refunds_to_date' => 0,
        'commission_base_in_month' => 110000, 'commission_in_month' => 22000,
        // October's ₪20 rolled over and November's ₪220 takes the balance past ₪200.
        'balance_brought_forward' => 2000, 'balance_due' => 24000, 'payable' => 24000, 'carried_forward' => 0,
        'assumed_paid_before' => 0, 'commission_to_date' => 24000,
    ])
        ->and(array_column($alpha['accounts'], 'account_id'))->toBe([$fixture['a1']->id, $fixture['a2']->id])
        ->and($alpha['accounts'][0])->toMatchArray([
            'payments_in_month' => 10000, 'commission_in_month' => 2000, 'paid_in_month' => true,
            'signup_at' => '2026-10-05T11:00:00+03:00', 'commission_until' => '2028-10-05T11:00:00+03:00',
        ]);

    // Signed up in September 2024: the November 2026 payment is past 24 months.
    expect($beta)->toMatchArray([
        'signups_in_month' => 0, 'signups_to_date' => 1, 'excluded_accounts' => 2,
        'payments_in_month' => 10000, 'payments_to_date' => 20000, 'commission_in_month' => 0,
        'balance_brought_forward' => 2000, 'balance_due' => 2000, 'payable' => 0, 'carried_forward' => 2000,
    ])
        ->and($report['totals'])->toMatchArray(['commission_in_month' => 22000, 'payable' => 24000, 'carried_forward' => 2000, 'signups_to_date' => 3])
        ->and($report['coverage'])->toMatchArray(['other_currency_rows' => 1, 'invalid_amount_rows' => 0]);

    Http::assertSent(fn (Request $request) => str_starts_with($request->url(), 'https://sandbox-api.paddle.com/adjustments?')
        && str_contains(urldecode($request->url()), $fixture['refunded']->paddle_id)
        && $request->method() === 'GET');
});

it('deducts an approved refund in the month Paddle approved it and carries a negative balance', function () {
    partnerFixture();
    $alpha = partnerStatement('2026-12')['partners'][0];

    expect(partnerStatement('2026-12'))->toMatchArray(['month_complete' => false])
        ->and($alpha)->toMatchArray([
            'payments_in_month' => 10000, 'refunds_in_month' => 100000, 'refunds_to_date' => 100000,
            'commission_base_in_month' => -90000, 'commission_in_month' => -18000,
            'balance_brought_forward' => 0, 'balance_due' => -18000, 'payable' => 0, 'carried_forward' => -18000,
            'assumed_paid_before' => 24000,
        ]);
});

it('says so, and leaves commission before refunds, when Paddle cannot be read', function () {
    partnerFixture(fakePaddle: false);
    Http::fake(['sandbox-api.paddle.com/*' => Http::response(['error' => ['code' => 'forbidden', 'detail' => 'no permission']], 403)]);
    $forbidden = partnerStatement('2026-12');
    expect($forbidden['refunds'])->toMatchArray(['status' => 'unavailable'])
        ->and($forbidden['partners'][0])->toMatchArray(['refunds_in_month' => 0, 'commission_in_month' => 2000]);

    config(['cashier.api_key' => null, 'cashier.auth_code' => null]);
    expect(partnerStatement('2026-12')['refunds'])->toMatchArray(['status' => 'unavailable', 'reason' => 'paddle_api_key_not_configured']);
});

it('rounds commission to the agora and refuses months that have not started', function () {
    expect(PartnerStatement::commission(3051))->toBe(610)
        ->and(PartnerStatement::commission(3053))->toBe(611)
        ->and(PartnerStatement::commission(-3053))->toBe(-611)
        ->and(PartnerStatement::money(-18000))->toBe('-180.00')
        ->and(PartnerStatement::money(5))->toBe('0.05')
        ->and(PartnerStatement::lastMonth())->toBe('2026-11')
        ->and(fn () => PartnerStatement::month('2026-13'))->toThrow(InvalidArgumentException::class)
        ->and(fn () => partnerStatement('2027-01'))->toThrow(InvalidArgumentException::class);
});

it('exports partner, account and total rows as CSV without contact details', function () {
    $fixture = partnerFixture();
    $statement = app(PartnerStatement::class);
    $csv = $statement->csv($statement->report(PartnerStatement::month('2026-11')));
    $rows = array_map('str_getcsv', explode("\n", trim($csv)));

    expect($rows[0])->toBe(PartnerStatement::CSV_COLUMNS)
        ->and(array_column($rows, 0))->toBe(['row_type', 'partner', 'account', 'account', 'partner', 'account', 'total'])
        ->and(array_combine($rows[0], $rows[1]))->toMatchArray([
            'partner_code' => 'partner_alpha', 'account_id' => '', 'signups_to_date' => '2',
            'payments_in_month' => '1100.00', 'commission_in_month' => '220.00', 'balance_brought_forward' => '20.00',
            'payable' => '240.00', 'carried_forward' => '0.00', 'refunds_status' => 'checked', 'currency' => 'ILS',
        ])
        ->and(array_combine($rows[0], $rows[3]))->toMatchArray([
            'partner_code' => 'partner_alpha', 'account_id' => (string) $fixture['a2']->id, 'signup_date' => '2026-11-10',
            'commission_until' => '2028-11-10', 'payments_in_month' => '1000.00', 'commission_in_month' => '200.00',
            'signups_to_date' => '', 'payable' => '',
        ])
        ->and(array_combine($rows[0], $rows[6]))->toMatchArray(['row_type' => 'total', 'payable' => '240.00', 'carried_forward' => '20.00'])
        ->and($csv)->not->toContain('@');
});

it('prints aggregates by default and the CSV on request', function () {
    $fixture = partnerFixture();

    expect(Artisan::call('formy:partner-statement', ['--month' => '2026-11']))->toBe(0);
    $output = Artisan::output();
    expect($output)->toContain('partner_alpha')->toContain('240.00')->toContain('partner_beta')
        ->not->toContain($fixture['a1']->email)->not->toContain('@');

    expect(Artisan::call('formy:partner-statement', ['--month' => '2026-11', '--csv' => true]))->toBe(0)
        ->and(Artisan::output())->toStartWith(implode(',', PartnerStatement::CSV_COLUMNS));

    expect(Artisan::call('formy:partner-statement', ['--month' => '2026-1']))->toBe(2);
});

it('serves the statement to admins only, uncached, as JSON or CSV', function () {
    partnerFixture();
    $this->getJson('/admin/partners/statement?month=2026-11')->assertUnauthorized();
    $this->actingAs(partnerAccount(null, '2026-07-01 00:00:00'))->getJson('/admin/partners/statement?month=2026-11')->assertForbidden();

    $admin = partnerAccount(null, '2026-07-01 00:00:00');
    config(['opnform.admin_emails' => [$admin->email]]);
    $response = $this->actingAs($admin)->getJson('/admin/partners/statement?month=2026-11')->assertSuccessful()
        ->assertJsonPath('contract', PartnerStatement::CONTRACT)
        ->assertJsonPath('partners.0.partner_code', 'partner_alpha')
        ->assertJsonPath('partners.0.payable', 24000);
    expect($response->headers->get('Cache-Control'))->toContain('no-store')->toContain('private');

    $csv = $this->get('/admin/partners/statement?month=2026-11&format=csv')->assertSuccessful();
    expect($csv->headers->get('Content-Type'))->toContain('text/csv')
        ->and($csv->headers->get('Cache-Control'))->toContain('no-store')
        ->and($csv->getContent())->toStartWith('row_type,month,partner_code');

    $this->getJson('/admin/partners/statement')->assertUnprocessable()->assertJsonValidationErrors(['month']);
    $this->getJson('/admin/partners/statement?month=2026-13')->assertUnprocessable()->assertJsonValidationErrors(['month']);
    $this->getJson('/admin/partners/statement?month=2027-01')->assertUnprocessable()->assertJsonValidationErrors(['month']);
    $this->getJson('/admin/partners/statement?month=2026-11&format=xml')->assertUnprocessable()->assertJsonValidationErrors(['format']);
});
