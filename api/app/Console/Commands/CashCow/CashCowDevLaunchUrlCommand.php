<?php

namespace App\Console\Commands\CashCow;

use App\Service\CashCow\CashCowDates;
use App\Service\CashCow\CashCowSignedRequest;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;

/**
 * Prints a settings-page URL with a freshly signed request, as CashCow would
 * open it. For local development and the dev harness only.
 *
 * With CASHCOW_DRIVER=fake any token opens the seeded demo store; a token
 * starting with `revoked` behaves like a store that removed the app.
 */
class CashCowDevLaunchUrlCommand extends Command
{
    protected $signature = 'cashcow:dev-launch-url
        {--token=demo-account-token : The account token to sign}
        {--perms=info,orders : Permissions to put in the request}
        {--json : Print only the signed_request value}';

    protected $description = 'Print a CashCow settings-page URL with a valid signed_request (non-production only)';

    public function handle(): int
    {
        if (app()->environment('production')) {
            $this->error('Refused in production.');

            return self::FAILURE;
        }

        $signer = CashCowSignedRequest::fromConfig();

        if (! $signer->configured()) {
            $this->error('Set CASHCOW_APP_TOKEN (any value works locally) first.');

            return self::FAILURE;
        }

        $payload = sprintf(
            '{app:%d,account_token:"%s",device:"desktop",date:"%s", perms:"%s"}',
            (int) (config('cashcow.app_id') ?? 0),
            addcslashes((string) $this->option('token'), '"\\'),
            CashCowDates::toTicks(CarbonImmutable::now()),
            addcslashes((string) $this->option('perms'), '"\\'),
        );

        $signed = $signer->encode($payload);

        if ($this->option('json')) {
            $this->line($signed);

            return self::SUCCESS;
        }

        $this->line(front_url('/cashcow/app?signed_request='.rawurlencode($signed)));

        return self::SUCCESS;
    }
}
