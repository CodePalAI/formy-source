<?php

namespace App\Console\Commands\CashCow;

use App\Jobs\CashCow\LocateCashCowOrderJob;
use App\Service\CashCow\Api\CashCowApiOrder;
use App\Service\CashCow\Api\FakeCashCowApi;
use Illuminate\Console\Command;

/**
 * Places an order in the pretend CashCow store and sends the "payment
 * completed" nudge for it, the way CashCow would after a checkout — so the
 * whole after-purchase path can be watched locally, end to end.
 *
 * Only with CASHCOW_DRIVER=fake, and never in production.
 */
class CashCowDevOrderCommand extends Command
{
    protected $signature = 'cashcow:dev-order
        {--status=4 : CashCow order status (4 paid, 6 delivered, 7 pending review, 1 phone/transfer, 9 claimed)}
        {--first=אורי : Customer first name}
        {--last=מזרחי : Customer last name}
        {--email=customer@example.test : Customer email (empty for none)}
        {--phone=0522345678 : Customer phone}
        {--product=5101 : Product id from the demo catalog (5101-5104)}
        {--total=189 : Order total in shekels}
        {--no-nudge : Only place the order; the next poll will find it}';

    protected $description = 'Place an order in the fake CashCow store and nudge Formy about it (local development only)';

    private const PRODUCTS = [
        '5101' => 'סדנת קרמיקה למתחילים',
        '5102' => 'סדנת אובניים — 4 מפגשים',
        '5103' => 'ערכת זיגוג ביתית',
        '5104' => 'שובר מתנה',
    ];

    public function handle(): int
    {
        if (app()->environment('production') || config('cashcow.driver') !== 'fake') {
            $this->error('Only with CASHCOW_DRIVER=fake, outside production.');

            return self::FAILURE;
        }

        $product = (string) $this->option('product');
        $name = self::PRODUCTS[$product] ?? null;

        if ($name === null) {
            $this->error('Unknown product. Use one of: '.implode(', ', array_keys(self::PRODUCTS)));

            return self::FAILURE;
        }

        $id = FakeCashCowApi::nextDevOrderId();
        $total = (float) $this->option('total');
        $row = FakeCashCowApi::row(
            $id,
            (int) $this->option('status'),
            (string) $this->option('first'),
            (string) $this->option('last'),
            (string) $this->option('email'),
            (string) $this->option('phone'),
            $total,
            'now',
            [['Id' => (int) $product, 'Name' => $name, 'Qty' => 1, 'Total' => $total]],
        );

        if ((string) $this->option('email') === '') {
            unset($row['Email']);
        }

        if (CashCowApiOrder::fromResponse($row) === null) {
            $this->error('That order would not parse; check the options.');

            return self::FAILURE;
        }

        FakeCashCowApi::placeDevOrder($row);
        $this->info("Placed order {$id} ({$name}, status {$this->option('status')}).");

        if (! $this->option('no-nudge')) {
            LocateCashCowOrderJob::dispatchSync($id);
            $this->info('Sent the payment-completed nudge. See the activity tab.');
        }

        return self::SUCCESS;
    }
}
