<?php

namespace App\Service\Revenue;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Audit\CheckoutEvidencePolicy;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use InvalidArgumentException;
use Laravel\Paddle\Cashier;
use RuntimeException;

class CheckoutEvidenceReport
{
    private const ROW_LIMIT = 20000;

    public function __construct(private RevenueMetricsReport $financial)
    {
    }

    public function report(CarbonInterface $from, CarbonInterface $to, int $unresolvedHours = 24): array
    {
        $observedAt = Carbon::now('UTC');
        if (!$from->lessThan($to) || $to->greaterThan($observedAt)
            || $from->diffInDays($observedAt) > 93 || $unresolvedHours < 1 || $unresolvedHours > 720) {
            throw new InvalidArgumentException('Require from < to <= now, at most 93 days of observations, and an unresolved horizon of 1..720 hours.');
        }
        $rows = AdminAuditLog::query()
            ->whereIn('action', [...CheckoutEvidencePolicy::EVENTS, 'checkout.viewed', 'checkout.started', 'checkout.abandoned'])
            ->where('created_at', '>=', $this->databaseTime($from))
            ->where('created_at', '<=', $this->databaseTime($observedAt))
            ->orderBy('id')->limit(self::ROW_LIMIT + 1)
            ->get(['id', 'actor_id', 'actor_type', 'impersonator_id', 'action', 'meta', 'session_id', 'created_at']);
        if ($rows->count() > self::ROW_LIMIT) {
            throw new RuntimeException('Checkout evidence exceeds the bounded report limit. Narrow the observation window; no partial report was returned.');
        }

        $eligible = $this->financial->eligibleUsers()->whereKey($rows->pluck('actor_id')->filter()->unique())
            ->get(['id', 'acquisition_channel', 'first_utm_source', 'first_utm_medium', 'first_referrer_domain'])->keyBy('id');
        $coverage = [
            'source_rows' => $rows->count(), 'legacy_or_invalid_rows' => 0,
            'followup_rows_after_window' => 0, 'duplicate_stage_rows' => 0,
            'identity_or_context_collision_groups' => 0, 'excluded_actor_groups' => 0,
            'guest_groups' => 0, 'eligible_identified_groups' => 0,
            'opened_without_request_groups' => 0, 'out_of_order_groups' => 0,
            'missing_transaction_id_attempts' => 0, 'unmatched_transaction_attempts' => 0,
            'wrong_billable_attempts' => 0, 'records_preceding_request_attempts' => 0,
        ];
        $groups = [];
        $transactionIds = [];
        foreach ($rows as $row) {
            $properties = $row->meta['properties'] ?? [];
            if (!is_array($properties) || ($row->meta['reported_by'] ?? null) !== 'client'
                || ($properties['checkout_contract'] ?? null) !== CheckoutEvidencePolicy::CONTRACT
                || !in_array($row->action, CheckoutEvidencePolicy::EVENTS, true)
                || !isset(CheckoutEvidencePolicy::properties($properties)['attempt_id'])) {
                if ($row->created_at->lessThan($to)) {
                    $coverage['legacy_or_invalid_rows']++;
                }
                continue;
            }
            if (!$row->created_at->lessThan($to)) {
                $coverage['followup_rows_after_window']++;
            }
            $groups[$properties['attempt_id']][] = $row;
            $safe = CheckoutEvidencePolicy::properties($properties);
            if (isset($safe['transaction_id'])) {
                $transactionIds[$safe['transaction_id']] = true;
            }
        }
        $records = collect();
        foreach (array_chunk(array_keys($transactionIds), 500) as $ids) {
            $records = $records->merge(Cashier::$transactionModel::query()->whereIn('paddle_id', $ids)->get()->keyBy('paddle_id'));
        }

        $observations = array_fill_keys(CheckoutEvidencePolicy::EVENTS, 0);
        $cohorts = [];
        $linkedRecords = [];
        foreach ($groups as $group) {
            $identities = [];
            $transactions = [];
            $flows = [];
            $stages = [];
            $excluded = false;
            $actorId = null;
            foreach ($group as $row) {
                $actorId = $row->actor_id;
                $identities[$actorId === null ? 'guest:'.($row->session_id ?? 'unlinked') : 'user:'.$actorId] = true;
                $excluded = $excluded || $row->impersonator_id !== null
                    || in_array($row->actor_type, ['admin', 'moderator', 'system'], true)
                    || ($actorId !== null && !$eligible->has($actorId));
                $props = CheckoutEvidencePolicy::properties($row->meta['properties']);
                if (isset($props['transaction_id'])) {
                    $transactions[$props['transaction_id']] = true;
                }
                if (isset($props['flow']) && $props['flow'] !== 'recovery_unknown') {
                    $flows[$props['flow']] = true;
                }
                if (isset($stages[$row->action])) {
                    $coverage['duplicate_stage_rows']++;
                    if ($row->created_at->lessThan($stages[$row->action]->created_at)) {
                        $stages[$row->action] = $row;
                    }
                } else {
                    $stages[$row->action] = $row;
                }
            }
            if (count($identities) !== 1 || count($transactions) > 1 || count($flows) > 1) {
                $coverage['identity_or_context_collision_groups']++;
                continue;
            }
            if ($excluded) {
                $coverage['excluded_actor_groups']++;
                continue;
            }
            $coverage[$actorId === null ? 'guest_groups' : 'eligible_identified_groups']++;
            foreach ($stages as $event => $row) {
                if ($row->created_at->lessThan($to)) {
                    $observations[$event]++;
                }
            }
            $request = $stages['checkout.open_requested'] ?? null;
            if ($request === null) {
                if (isset($stages['checkout.opened'])) {
                    $coverage['opened_without_request_groups']++;
                }
                continue;
            }
            if (!$request->created_at->lessThan($to)) {
                continue;
            }
            $opened = $stages['checkout.opened'] ?? null;
            if ($opened && $opened->created_at->lessThan($request->created_at)) {
                $coverage['out_of_order_groups']++;
            }
            $flow = array_key_first($flows) ?? 'recovery_unknown';
            $rawChannel = $actorId === null ? null : AcquisitionChannel::forUser($eligible[$actorId]);
            $channel = in_array($rawChannel, AcquisitionChannel::ALL, true)
                ? $rawChannel : ($rawChannel ? 'other' : 'unknown');
            $population = $actorId === null ? 'guest' : 'eligible_identified';
            $key = $population.':'.$channel.':'.$flow;
            $cohorts[$key] ??= [
                'population' => $population, 'original_acquisition_channel' => $channel,
                'provider' => 'paddle', 'flow' => $flow,
                'requested_attempts' => 0, 'opened_attempts' => 0, 'failed_attempts' => 0,
                'closed_attempts' => 0, 'browser_completion_attempts' => 0,
                'linked_completed_original_record_attempts' => 0,
                'mature_opened_without_observed_completion' => 0,
            ];
            $cohorts[$key]['requested_attempts']++;
            foreach ([
                'checkout.opened' => 'opened_attempts', 'checkout.failed' => 'failed_attempts',
                'checkout.closed' => 'closed_attempts', 'checkout.completion_reported' => 'browser_completion_attempts',
            ] as $event => $metric) {
                if (isset($stages[$event])) {
                    $cohorts[$key][$metric]++;
                }
            }

            $matchedCompleted = false;
            $transactionId = array_key_first($transactions);
            if ($transactionId === null) {
                $coverage['missing_transaction_id_attempts']++;
            } elseif ($actorId !== null) {
                $record = $records->get($transactionId);
                if (!$record) {
                    $coverage['unmatched_transaction_attempts']++;
                } elseif ($record->billable_type !== (new User())->getMorphClass()
                    || (string) $record->billable_id !== (string) $actorId) {
                    $coverage['wrong_billable_attempts']++;
                } elseif ($record->created_at && $record->created_at->lessThanOrEqualTo($observedAt)) {
                    $linkedRecords[$transactionId] = $record;
                    $matchedCompleted = $record->status === 'completed'
                        && $record->billed_at !== null && $record->billed_at->lessThanOrEqualTo($observedAt);
                    if ($record->billed_at && $record->billed_at->lessThan($request->created_at)) {
                        $coverage['records_preceding_request_attempts']++;
                    }
                    if ($matchedCompleted) {
                        $cohorts[$key]['linked_completed_original_record_attempts']++;
                    }
                }
            }
            if ($opened && $opened->created_at->lessThanOrEqualTo($observedAt->copy()->subHours($unresolvedHours))
                && !isset($stages['checkout.completion_reported']) && !$matchedCompleted) {
                $cohorts[$key]['mature_opened_without_observed_completion']++;
            }
        }

        return [
            'contract_version' => CheckoutEvidencePolicy::CONTRACT,
            'financial_contract_version' => RevenueMetricContract::VERSION,
            'source' => 'first_party_client_reports_joined_to_local_cashier_records',
            'from' => Carbon::instance($from)->utc()->toIso8601String(),
            'to_exclusive' => Carbon::instance($to)->utc()->toIso8601String(),
            'observed_at' => $observedAt->toIso8601String(),
            'unresolved_horizon_hours' => $unresolvedHours,
            'coverage' => $coverage,
            'distinct_observations_in_window' => $observations,
            'attempt_cohorts' => array_values($cohorts),
            'linked_original_records' => $this->originalRecords($linkedRecords),
            'financial_outcomes' => RevenueMetricContract::unavailableOutcomes(),
            'opened_to_settled_payment_rate' => RevenueMetricContract::unavailable('seller_settlement_not_recorded'),
            'plan_selection_to_open_rate' => RevenueMetricContract::unavailable('selection_and_attempt_not_durably_linked_across_auth'),
            'limitations' => [
                'Client reports are unverified observations, not a census. Attempts and browser IDs are not sessions or customers.',
                'Deduplication is within an attempt, not exactly-once transport; collisions are excluded, not merged.',
                'Guest observations are not linked to accounts using browser IDs, email, URLs or custom_data.',
                'Original acquisition channel belongs to the authenticated account; checkout source and recovery are not first touch.',
                'SDK completion, return URLs, access status and marketing events never prove payment.',
                'Linked originals include zero, negative and fully credited invoices; they do not establish captured, settled or retained revenue.',
                'Mature unresolved means no observed completion in this data, not abandonment or nonpayment.',
                'First-party audit and consent-gated PostHog are separate sources; SDK blocking, consent denial, sampling, retention and failed delivery leave unknown coverage.',
                'Late or absent requests cannot reconstruct missing attempts. Local reads are best-effort, not an atomic accounting snapshot.',
                'Recurring renewals and unobserved provider transactions are outside this browser-attempt report.',
            ],
        ];
    }

    private function originalRecords(array $records): array
    {
        $groups = [];
        foreach ($records as $record) {
            $currency = RevenueMetricContract::currency($record->currency);
            $status = in_array($record->status, ['draft', 'ready', 'billed', 'paid', 'completed', 'canceled', 'past_due'], true)
                ? $record->status : 'unknown';
            $key = $status.':'.($currency ?? 'invalid');
            $groups[$key] ??= [
                'source' => 'local_cashier_transaction', 'status' => $status, 'currency' => $currency,
                'records' => 0, 'amount_signs' => ['positive' => 0, 'zero' => 0, 'negative' => 0, 'unknown' => 0],
                'amount_shapes' => [], 'original_total_minor_units' => 0, 'original_tax_minor_units' => 0,
                'sum_status' => $currency === null ? 'unavailable' : 'available',
            ];
            $group = &$groups[$key];
            $group['records']++;
            $amount = RevenueMetricContract::amount($record->getRawOriginal('total'));
            $tax = RevenueMetricContract::amount($record->getRawOriginal('tax'));
            $sign = match ($amount['sign']) {
                1 => 'positive', 0 => 'zero', -1 => 'negative', default => 'unknown'
            };
            $group['amount_signs'][$sign]++;
            $group['amount_shapes'][$amount['shape']] = ($group['amount_shapes'][$amount['shape']] ?? 0) + 1;
            foreach (['original_total_minor_units' => $amount, 'original_tax_minor_units' => $tax] as $field => $value) {
                $group[$field] = $currency !== null && $value['minor_units'] !== null
                    ? RevenueMetricContract::add($group[$field], $value['minor_units']) : null;
                if ($group[$field] === null) {
                    $group['sum_status'] = 'unavailable';
                }
            }
            unset($group);
        }
        foreach ($groups as &$group) {
            foreach (['original_total_minor_units', 'original_tax_minor_units'] as $field) {
                $group[$field] = $group[$field] === null ? null : (string) $group[$field];
            }
        }

        return array_values($groups);
    }

    private function databaseTime(CarbonInterface $time): string
    {
        return Carbon::instance($time)->utc()->format('Y-m-d H:i:s');
    }
}
