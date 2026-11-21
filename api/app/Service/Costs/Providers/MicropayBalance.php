<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Pool;
use Illuminate\Support\Facades\DB;

/**
 * Micropay: every SMS Formy sends, from a prepaid balance counted in messages.
 *
 * The balance comes from Micropay's own balance call: the send endpoint with
 * `act=credit` (https://site.micropay.co.il/api/sms-balance.php), JSON mode,
 * which answers `{"status":1,"message":"OK","data":{"credit":15000}}`. The
 * token needs SMS-services permission, which sending already requires.
 *
 * A send Micropay refused for want of credit (MicropayProvider records
 * `insufficient_credit`) is kept as the last out-of-credit error.
 */
class MicropayBalance extends CostProvider
{
    private const ENDPOINT = 'https://www.micropay.co.il/extApi/scheduleSms.php';

    public function inUse(): bool
    {
        return filled(config('messaging.micropay.api_token'));
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $this->http($pool, 'credit')
            ->asJson()
            ->acceptJson()
            ->post(self::ENDPOINT, [
                'token' => (string) config('messaging.micropay.api_token'),
                'act' => 'credit',
            ]);
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $response = $this->response($responses, 'credit');
        $status = $response->json('status');
        $credit = $response->json('data.credit');

        if (in_array($status, [0, '0'], true)) {
            // Micropay answers a parameter error, the token included, with
            // status 0. Its description is not stored.
            throw CheckFailed::error('unauthorized');
        }
        if (! in_array($status, [1, '1'], true) || ! is_numeric($credit)) {
            throw CheckFailed::error('invalid_response');
        }

        $monthStart = self::dbTime($context->monthStart());
        $sent = DB::table('messaging_deliveries')
            ->where('provider', 'micropay')
            ->whereNotNull('accepted_at')
            ->where('created_at', '>=', $monthStart)
            ->count();

        $exhausted = DB::table('messaging_deliveries')
            ->where('provider', 'micropay')
            ->where('error_code', 'insufficient_credit')
            ->max('created_at');

        return new CheckResult(
            balance: (float) $credit,
            balanceUnit: 'sms',
            details: ['sent_mtd' => $sent],
            exhaustedAt: $exhausted !== null ? CarbonImmutable::parse((string) $exhausted, (string) (config('app.timezone') ?: 'UTC')) : null,
        );
    }
}
