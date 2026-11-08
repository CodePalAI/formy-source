<?php

namespace App\Console\Commands;

use App\Mail\SalesDigestMail;
use App\Service\Sales\SalesDigest;
use App\Service\Sales\SalesMailbox;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Mail;

/**
 * Email the founder the accounts worth a personal message today.
 *
 * Nothing is sent to customers. Sent to the sales mailbox, falling back to
 * `ADMIN_EMAILS` like the homepage sales form, and skipped when the day had
 * nothing to report.
 */
class SendSalesDigest extends Command
{
    protected $signature = 'formy:sales-digest
                            {--hours=24 : How far back to look}
                            {--dry-run : Print the counts without sending}';

    protected $description = 'Email the daily list of accounts that showed buying intent';

    public function handle(SalesDigest $digest): int
    {
        $hours = max(1, (int) $this->option('hours'));
        $data = $digest->collect(now()->subHours($hours));

        $counts = collect($data)->only(['signer_blocked', 'checkout_interest', 'near_quota', 'trials_started', 'trials_ending', 'signups', 'discount_requests'])
            ->map(fn ($rows) => count($rows))->all();
        $this->line('sales digest: '.json_encode($counts));

        if (SalesDigest::isEmpty($data)) {
            $this->info('sales digest: nothing to report');

            return self::SUCCESS;
        }

        $recipients = SalesMailbox::recipients();
        if ($recipients === []) {
            $this->warn('sales digest: no recipient configured (FORMY_SALES_EMAIL or ADMIN_EMAILS)');

            return self::SUCCESS;
        }

        if ($this->option('dry-run')) {
            return self::SUCCESS;
        }

        Mail::to($recipients)->send(new SalesDigestMail($data));
        $this->info('sales digest: sent to '.count($recipients).' recipient(s)');

        return self::SUCCESS;
    }
}
