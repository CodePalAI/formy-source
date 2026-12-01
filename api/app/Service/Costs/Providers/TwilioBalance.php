<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Illuminate\Http\Client\Pool;

/**
 * Twilio: an SMS and WhatsApp driver Formy supports but production does not
 * use today. Prepaid; the account balance is
 * `GET /2010-04-01/Accounts/{AccountSid}/Balance.json`.
 */
class TwilioBalance extends CostProvider
{
    public function inUse(): bool
    {
        return filled(config('messaging.twilio.account_sid')) && filled(config('messaging.twilio.auth_token'));
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $sid = (string) config('messaging.twilio.account_sid');
        if (preg_match('/\AAC[0-9a-fA-F]{32}\z/', $sid) !== 1) {
            throw CheckFailed::setup('invalid_account_sid');
        }

        $this->http($pool, 'balance')
            ->withBasicAuth($sid, (string) config('messaging.twilio.auth_token'))
            ->acceptJson()
            ->get("https://api.twilio.com/2010-04-01/Accounts/{$sid}/Balance.json");
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $response = $this->response($responses, 'balance');
        $balance = self::number($response->json('balance'));
        if ($balance === null) {
            throw CheckFailed::error('invalid_response');
        }

        return new CheckResult(
            balance: $balance,
            balanceUnit: strtoupper((string) ($response->json('currency') ?: 'USD')),
        );
    }
}
