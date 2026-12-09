<?php

namespace App\Service\Audit;

use InvalidArgumentException;

/**
 * Derives aggregate observations, never ownership of anonymous browser history.
 * Input is a minimal local projection; no database, clock or vendor dependency.
 */
class BrowserObservationModel
{
    public const VERSION = 'browser-observations-v1';
    public const MAX_HISTORY_MS = 90 * 86400000;
    public const MAX_ROWS = 100000;
    public const PATH_FAMILIES = ['tools', 'blog', 'templates', 'auth', 'authoring', 'marketing', 'other_or_unknown'];
    public const CHECKOUT_PAGE_ACTIONS = ['pricing.viewed', 'checkout.return_viewed'];
    public const ENTRY_ACTIONS = ['navigation.page_view', 'checkout.viewed', ...self::CHECKOUT_PAGE_ACTIONS];

    public static function validateOptions(array $options): void
    {
        foreach (['history_from_ms', 'from_ms', 'to_ms', 'idle_seconds', 'max_span_seconds', 'row_limit'] as $key) {
            if (!isset($options[$key]) || !is_int($options[$key])) {
                throw new InvalidArgumentException('Observation bounds and limits must be explicit integers.');
            }
        }
        if ($options['history_from_ms'] > $options['from_ms']
            || $options['from_ms'] >= $options['to_ms']
            || $options['to_ms'] - $options['history_from_ms'] > self::MAX_HISTORY_MS) {
            throw new InvalidArgumentException('Require history_from <= from < to within a maximum 90-day extraction.');
        }
        if ($options['idle_seconds'] < 60
            || $options['idle_seconds'] > $options['max_span_seconds']
            || $options['max_span_seconds'] > 86400
            || $options['row_limit'] < 1
            || $options['row_limit'] > self::MAX_ROWS) {
            throw new InvalidArgumentException('Require 60 <= idle <= maximum span <= 86400 seconds and 1..100000 rows.');
        }
    }

    public function summarize(iterable $rows, array $options): array
    {
        self::validateOptions($options);
        $source = ['input_rows' => 0, 'duplicate_source_rows' => 0, 'outside_history_rows' => 0, 'history_rows' => 0];
        $seen = [];
        $history = [];
        foreach ($rows as $row) {
            if (++$source['input_rows'] > $options['row_limit']) {
                throw new InvalidArgumentException('Audit extraction exceeds the row limit; narrow the history window.');
            }
            if (!is_array($row) || !isset($row['id'], $row['at_ms'])
                || !is_int($row['id']) || $row['id'] < 1 || !is_int($row['at_ms'])) {
                throw new InvalidArgumentException('Observation rows require a positive source ID and integer timestamp.');
            }
            if (isset($row['actor_id']) && (!is_int($row['actor_id']) || $row['actor_id'] < 1)) {
                throw new InvalidArgumentException('Recorded actor IDs must be positive integers or null.');
            }
            if (isset($seen[$row['id']])) {
                if ($seen[$row['id']] !== $row) {
                    throw new InvalidArgumentException('Conflicting records share a source ID.');
                }
                $source['duplicate_source_rows']++;
                continue;
            }
            $seen[$row['id']] = $row;
            if ($row['at_ms'] < $options['history_from_ms'] || $row['at_ms'] >= $options['to_ms']) {
                $source['outside_history_rows']++;
                continue;
            }
            $history[] = $row;
        }
        unset($seen);
        usort($history, static fn (array $a, array $b) => [$a['at_ms'], $a['id']] <=> [$b['at_ms'], $b['id']]);
        $source['history_rows'] = count($history);

        $rawIdentity = [];
        foreach ($history as $row) {
            $browser = $this->browserId($row);
            if ($browser === null) {
                continue;
            }
            $rawIdentity[$browser] ??= ['accounts' => [], 'excluded' => false, 'unresolved' => false, 'impersonated' => false];
            if (isset($row['actor_id'])) {
                $rawIdentity[$browser]['accounts'][(string) $row['actor_id']] = true;
            }
            $raw = &$rawIdentity[$browser];
            $raw['excluded'] = $raw['excluded']
                || in_array($row['actor_role'] ?? null, ['admin', 'moderator'], true)
                || in_array($row['actor_type'] ?? null, ['admin', 'moderator'], true)
                || (isset($row['actor_id']) && ($row['actor_eligibility'] ?? null) === 'excluded');
            $unresolved = isset($row['actor_id'])
                ? !in_array($row['actor_type'] ?? null, ['user', 'admin', 'moderator'], true)
                    || !in_array($row['actor_eligibility'] ?? null, ['eligible', 'excluded'], true)
                : ($row['actor_type'] ?? null) !== 'guest';
            $raw['unresolved'] = $raw['unresolved'] || $unresolved;
            $raw['impersonated'] = $raw['impersonated'] || ($row['impersonated'] ?? false);
            unset($raw);
        }

        $entries = [
            'candidate_rows' => 0, 'accepted' => 0,
            'excluded_by_first_reason' => array_fill_keys([
                'exit_sample', 'unsupported_entry', 'heuristic_bot', 'historical_staff',
                'impersonated', 'current_ineligible_account', 'unresolved_actor',
            ], 0),
            'identity' => ['anonymous_unassigned' => 0, 'eligible_account_on_row' => 0],
            'without_valid_browser_id' => 0,
            'distinct_eligible_accounts_on_rows' => 0,
            'by_device' => [], 'by_path_family' => [], 'by_contract' => [],
            'country_coverage' => ['recorded_code' => 0, 'unknown' => 0],
        ];
        $accounts = $reportBrowsers = $firstFamilies = $windows = $currentWindows = [];
        $idleMs = $options['idle_seconds'] * 1000;
        $maxMs = $options['max_span_seconds'] * 1000;
        foreach ($history as $row) {
            if (!in_array($row['action'] ?? null, self::ENTRY_ACTIONS, true)) {
                continue;
            }
            $inReport = $row['at_ms'] >= $options['from_ms'];
            $reason = $this->entryExclusion($row);
            if ($inReport) {
                $entries['candidate_rows']++;
                if ($reason !== null) {
                    $entries['excluded_by_first_reason'][$reason]++;
                }
            }
            if ($reason !== null) {
                continue;
            }
            $browser = $this->browserId($row);
            $device = in_array($row['device'] ?? null, ['mobile', 'tablet', 'desktop'], true) ? $row['device'] : 'unknown';
            $family = in_array($row['path_family'] ?? null, self::PATH_FAMILIES, true) ? $row['path_family'] : 'other_or_unknown';
            if ($inReport) {
                $entries['accepted']++;
                $entries['identity'][isset($row['actor_id']) ? 'eligible_account_on_row' : 'anonymous_unassigned']++;
                if (isset($row['actor_id'])) {
                    $accounts[$row['actor_id']] = true;
                }
                $entries['without_valid_browser_id'] += (int) ($browser === null);
                $this->increment($entries['by_device'], $device);
                $this->increment($entries['by_path_family'], $family);
                $this->increment($entries['by_contract'], $row['entry_contract']);
                $country = $row['country'] ?? null;
                $knownCountry = is_string($country) && $country !== 'XX' && preg_match('/^[A-Z]{2}$/D', $country);
                $entries['country_coverage'][$knownCountry ? 'recorded_code' : 'unknown']++;
                if ($browser !== null) {
                    $reportBrowsers[$browser] = true;
                }
            }
            if ($browser === null) {
                continue;
            }
            $firstFamilies[$browser] ??= $family;
            $index = $currentWindows[$browser] ?? null;
            if ($index === null
                || $row['at_ms'] - $windows[$index]['last'] >= $idleMs
                || $row['at_ms'] - $windows[$index]['first'] >= $maxMs) {
                $index = count($windows);
                $windows[] = [
                    'first' => $row['at_ms'], 'last' => $row['at_ms'], 'devices' => [],
                    'has_report_entry' => false,
                    'left_uncertain' => !isset($currentWindows[$browser])
                        && $row['at_ms'] - $options['history_from_ms'] < $idleMs,
                ];
                $currentWindows[$browser] = $index;
            }
            $windows[$index]['last'] = $row['at_ms'];
            $windows[$index]['devices'][$device] = true;
            $windows[$index]['has_report_entry'] = $windows[$index]['has_report_entry'] || $inReport;
        }
        $entries['distinct_eligible_accounts_on_rows'] = count($accounts);
        foreach (['by_device', 'by_path_family', 'by_contract'] as $key) {
            ksort($entries[$key]);
        }

        $identity = [
            'browser_ids_with_report_entries' => count($reportBrowsers),
            'no_recorded_account' => 0, 'one_recorded_account_not_ownership' => 0, 'multiple_recorded_accounts' => 0,
            'with_excluded_actor_evidence' => 0, 'with_unresolved_actor_evidence' => 0, 'with_impersonation_evidence' => 0,
        ];
        $families = [];
        foreach ($reportBrowsers as $browser => $_) {
            $raw = $rawIdentity[$browser];
            $count = count($raw['accounts']);
            $identity[match (true) {
                $count === 0 => 'no_recorded_account',
                $count === 1 => 'one_recorded_account_not_ownership',
                default => 'multiple_recorded_accounts',
            }]++;
            $identity['with_excluded_actor_evidence'] += (int) $raw['excluded'];
            $identity['with_unresolved_actor_evidence'] += (int) $raw['unresolved'];
            $identity['with_impersonation_evidence'] += (int) $raw['impersonated'];
            $this->increment($families, $firstFamilies[$browser]);
        }
        ksort($families);

        $observations = [
            'windows_with_report_entries' => 0, 'started_before_report' => 0,
            'left_boundary_uncertain' => 0, 'right_boundary_uncertain' => 0, 'by_device' => [],
        ];
        foreach ($windows as $window) {
            if (!$window['has_report_entry']) {
                continue;
            }
            $observations['windows_with_report_entries']++;
            $observations['started_before_report'] += (int) ($window['first'] < $options['from_ms']);
            $observations['left_boundary_uncertain'] += (int) $window['left_uncertain'];
            $observations['right_boundary_uncertain'] += (int) (
                $options['to_ms'] - $window['last'] < $idleMs && $options['to_ms'] - $window['first'] < $maxMs
            );
            $device = count($window['devices']) > 1 ? 'mixed' : array_key_first($window['devices']);
            $this->increment($observations['by_device'], $device);
        }
        ksort($observations['by_device']);

        return [
            'contract_version' => self::VERSION,
            'model' => [
                'basis' => 'retained_accepted_entry_timestamps',
                'idle_seconds' => $options['idle_seconds'], 'max_span_seconds' => $options['max_span_seconds'],
                'split_at_threshold' => 'greater_than_or_equal',
                'entry_counts' => 'source_rows_not_proven_unique_page_visits',
                'identity_evidence' => 'all_extracted_rows_before_exclusions_not_browser_lifetime',
                'candidate_actions' => self::ENTRY_ACTIONS,
                'checkout_page_contract' => CheckoutEvidencePolicy::CONTRACT,
            ],
            'source' => $source,
            'entries' => $entries,
            'browser_identity' => $identity,
            'first_observed_entry_families' => $families,
            'observations' => $observations,
            'coverage' => [
                'prior_browser_history' => 'unknown', 'collection_started_at' => 'unknown',
                'unobserved_collection_gaps' => 'unknown', 'vendor_consent' => 'not_recorded_in_audit',
                'browser_to_signup_conversion' => 'unavailable', 'lifetime_first_touch' => 'not_derived',
                'eligibility' => 'current_account_policy_plus_recorded_role_and_impersonation_not_complete_historical_status',
                'device' => 'recorded_user_agent_heuristic_not_verified_human_or_viewport',
                'geography' => 'recorded_country_code_not_verified_residence_unknown_stays_unknown',
                'checkout' => 'legacy_views_separate_from_exact_v1_pages_no_modal_sdk_or_payment_inference',
            ],
        ];
    }

    private function browserId(array $row): ?string
    {
        $id = $row['browser_id'] ?? null;

        return is_string($id) && preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $id) ? $id : null;
    }

    private function actorExclusion(array $row): ?string
    {
        if (in_array($row['actor_role'] ?? null, ['admin', 'moderator'], true)
            || in_array($row['actor_type'] ?? null, ['admin', 'moderator'], true)) {
            return 'historical_staff';
        }
        if ($row['impersonated'] ?? false) {
            return 'impersonated';
        }
        if (isset($row['actor_id'])) {
            if (($row['actor_eligibility'] ?? null) === 'excluded') {
                return 'current_ineligible_account';
            }

            return ($row['actor_type'] ?? null) === 'user' && ($row['actor_eligibility'] ?? null) === 'eligible'
                ? null : 'unresolved_actor';
        }

        return ($row['actor_type'] ?? null) === 'guest' ? null : 'unresolved_actor';
    }

    private function entryExclusion(array $row): ?string
    {
        if (($row['phase'] ?? null) === 'exit') {
            return 'exit_sample';
        }
        $contracts = match ($row['action'] ?? null) {
            'navigation.page_view' => ['legacy', AuthoringRoutePolicy::CONTRACT],
            'checkout.viewed' => ['checkout_view'],
            'pricing.viewed', 'checkout.return_viewed' => [CheckoutEvidencePolicy::CONTRACT],
            default => [],
        };
        if (!in_array($row['phase'] ?? null, [null, '', 'enter'], true)
            || !in_array($row['entry_contract'] ?? null, $contracts, true)) {
            return 'unsupported_entry';
        }
        if (($row['device'] ?? null) === 'bot') {
            return 'heuristic_bot';
        }

        return $this->actorExclusion($row);
    }

    private function increment(array &$counts, string $key): void
    {
        $counts[$key] = ($counts[$key] ?? 0) + 1;
    }
}
