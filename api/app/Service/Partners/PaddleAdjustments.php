<?php

namespace App\Service\Partners;

use App\Service\Revenue\RevenueMetricContract;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;
use Laravel\Paddle\Cashier;
use Throwable;

/**
 * Refunds, credits and chargebacks on given Paddle transactions, read from
 * Paddle's adjustments API.
 *
 * Formy keeps Paddle transactions locally (Cashier mirrors
 * `transaction.completed`), but not adjustments. Paddle records a refund
 * alongside the transaction and leaves the transaction unchanged, so the local
 * `transactions` rows never show one. The partner statement pays commission
 * net of refunds, so it asks Paddle for them here: GET only, scoped to the
 * statement's own transactions, nothing written or stored.
 *
 * Counted: approved `refund`, `credit`, `chargeback` and `chargeback_warning`
 * adjustments, in the month Paddle last updated them (for a refund, when it
 * was approved). A reversed chargeback or credit is marked `reversed` by
 * Paddle and so drops out, and its `*_reverse` counterpart is ignored, which
 * nets the pair to zero. Pending and rejected refunds are not counted.
 */
class PaddleAdjustments
{
    public const DEDUCTING_ACTIONS = ['refund', 'credit', 'chargeback', 'chargeback_warning'];

    private const PER_PAGE = 50;

    private const MAX_PAGES = 20;

    /**
     * @param list<string> $transactionIds Paddle transaction ids (`txn_…`)
     * @return array{
     *     status: 'checked'|'unavailable',
     *     reason: ?string,
     *     adjustments: list<array{id: string, transaction_id: string, action: string, currency: ?string, net_minor: ?int, effective_at: CarbonImmutable}>
     * }
     */
    public function forTransactions(array $transactionIds): array
    {
        $ids = array_values(array_unique(array_filter(
            $transactionIds,
            fn ($id) => is_string($id) && preg_match('/^txn_[a-z\d]{26}$/D', $id) === 1,
        )));
        if ($ids === []) {
            return self::result('checked', null, []);
        }
        if (empty(config('cashier.api_key', config('cashier.auth_code')))) {
            return self::result('unavailable', 'paddle_api_key_not_configured', []);
        }

        $adjustments = [];
        foreach (array_chunk($ids, self::PER_PAGE) as $chunk) {
            $after = null;
            for ($page = 1; ; $page++) {
                if ($page > self::MAX_PAGES) {
                    return self::result('unavailable', 'paddle_too_many_pages', []);
                }
                try {
                    $response = Cashier::api('GET', 'adjustments', array_filter([
                        'transaction_id' => implode(',', $chunk),
                        'per_page' => self::PER_PAGE,
                        'after' => $after,
                    ], fn ($value) => $value !== null));
                } catch (Throwable $exception) {
                    Log::warning('Partner statement could not read Paddle adjustments', [
                        'exception' => $exception::class,
                        'message' => mb_substr($exception->getMessage(), 0, 300),
                    ]);

                    return self::result('unavailable', 'paddle_request_failed', []);
                }
                if ($response->failed()) {
                    return self::result('unavailable', 'paddle_http_'.$response->status(), []);
                }
                $data = $response->json('data');
                if (!is_array($data) || !array_is_list($data)) {
                    return self::result('unavailable', 'paddle_response_malformed', []);
                }
                foreach ($data as $adjustment) {
                    $parsed = is_array($adjustment) ? self::parse($adjustment, $chunk) : null;
                    if ($parsed !== null) {
                        $adjustments[$parsed['id']] = $parsed;
                    }
                }
                $last = $data === [] ? null : ($data[count($data) - 1]['id'] ?? null);
                if ($response->json('meta.pagination.has_more') !== true || !is_string($last)) {
                    break;
                }
                $after = $last;
            }
        }

        return self::result('checked', null, array_values($adjustments));
    }

    /**
     * @param list<string> $requested
     */
    private static function parse(array $adjustment, array $requested): ?array
    {
        $id = $adjustment['id'] ?? null;
        $transactionId = $adjustment['transaction_id'] ?? null;
        $action = $adjustment['action'] ?? null;
        if (!is_string($id) || !is_string($transactionId) || !in_array($transactionId, $requested, true)
            || !in_array($action, self::DEDUCTING_ACTIONS, true)
            || ($adjustment['status'] ?? null) !== 'approved') {
            return null;
        }
        $time = $adjustment['updated_at'] ?? $adjustment['created_at'] ?? null;
        try {
            $effectiveAt = is_string($time) && $time !== '' ? CarbonImmutable::parse($time)->utc() : null;
        } catch (Throwable) {
            $effectiveAt = null;
        }
        if ($effectiveAt === null) {
            return null;
        }
        $totals = is_array($adjustment['totals'] ?? null) ? $adjustment['totals'] : [];
        $total = RevenueMetricContract::amount($totals['total'] ?? null)['minor_units'];
        $tax = RevenueMetricContract::amount($totals['tax'] ?? null)['minor_units'];
        $net = $total !== null && $tax !== null ? RevenueMetricContract::subtract($total, $tax) : null;

        return [
            'id' => $id,
            'transaction_id' => $transactionId,
            'action' => $action,
            'currency' => RevenueMetricContract::currency($adjustment['currency_code'] ?? $totals['currency_code'] ?? null),
            'net_minor' => $net !== null ? abs($net) : null,
            'effective_at' => $effectiveAt,
        ];
    }

    private static function result(string $status, ?string $reason, array $adjustments): array
    {
        return ['status' => $status, 'reason' => $reason, 'adjustments' => $adjustments];
    }
}
