<?php

use App\Service\Audit\BrowserObservationModel;
use App\Service\Audit\CheckoutEvidencePolicy;

function observationBounds(array $overrides = []): array
{
    return array_replace([
        'history_from_ms' => 0,
        'from_ms' => 0,
        'to_ms' => 172800000,
        'idle_seconds' => 1800,
        'max_span_seconds' => 86400,
        'row_limit' => 100,
    ], $overrides);
}

function observationRow(int $id, int $at, array $overrides = []): array
{
    return array_replace([
        'id' => $id, 'at_ms' => $at, 'browser_id' => 'synthetic-browser',
        'actor_id' => null, 'actor_type' => 'guest', 'actor_role' => null,
        'actor_eligibility' => 'unresolved', 'impersonated' => false,
        'action' => 'navigation.page_view', 'phase' => null,
        'entry_contract' => 'legacy', 'path_family' => 'tools',
        'device' => 'mobile', 'country' => null,
    ], $overrides);
}

it('counts entries rather than repeated exits and only deduplicates identical source rows', function () {
    $entry = observationRow(1, 1000);
    $report = (new BrowserObservationModel())->summarize([
        observationRow(4, 4000, ['phase' => 'exit']),
        $entry,
        observationRow(2, 2000, ['phase' => 'exit']),
        $entry,
        observationRow(3, 3000),
    ], observationBounds());

    expect($report['source'])->toMatchArray(['input_rows' => 5, 'duplicate_source_rows' => 1, 'history_rows' => 4])
        ->and($report['entries']['candidate_rows'])->toBe(4)
        ->and($report['entries']['accepted'])->toBe(2)
        ->and($report['entries']['excluded_by_first_reason']['exit_sample'])->toBe(2)
        ->and($report['observations']['windows_with_report_entries'])->toBe(1);
});

it('detects shared accounts before exclusions without crediting anonymous activity', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 1000),
        observationRow(2, 2000, ['actor_id' => 10, 'actor_type' => 'admin', 'actor_eligibility' => 'excluded']),
        observationRow(3, 3000, ['actor_id' => 20, 'actor_type' => 'user', 'actor_eligibility' => 'eligible']),
    ], observationBounds());

    expect($report['entries']['accepted'])->toBe(2)
        ->and($report['entries']['identity'])->toBe(['anonymous_unassigned' => 1, 'eligible_account_on_row' => 1])
        ->and($report['browser_identity']['multiple_recorded_accounts'])->toBe(1)
        ->and($report['browser_identity']['with_excluded_actor_evidence'])->toBe(1)
        ->and($report['entries']['excluded_by_first_reason']['historical_staff'])->toBe(1);
});

it('keeps a lone recorded account separate from anonymous ownership and other browsers', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 1000),
        observationRow(2, 2000, ['actor_id' => 20, 'actor_type' => 'user', 'actor_eligibility' => 'eligible']),
        observationRow(3, 3000, ['browser_id' => 'second-browser', 'actor_id' => 20, 'actor_type' => 'user', 'actor_eligibility' => 'eligible']),
    ], observationBounds());

    expect($report['browser_identity']['one_recorded_account_not_ownership'])->toBe(2)
        ->and($report['entries']['identity']['anonymous_unassigned'])->toBe(1)
        ->and($report['observations']['windows_with_report_entries'])->toBe(2)
        ->and($report['entries']['distinct_eligible_accounts_on_rows'])->toBe(1);
});

it('retains overlapping raw actor risks from excluded non-entry rows without extending windows', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 0),
        observationRow(2, 1700000, [
            'actor_id' => 10, 'actor_type' => 'user', 'actor_eligibility' => 'excluded',
            'impersonated' => true, 'device' => 'bot', 'action' => 'auth.login',
        ]),
        observationRow(3, 1750000, ['actor_type' => 'user', 'impersonated' => true, 'action' => 'auth.logout']),
        observationRow(4, 1800000, ['actor_id' => 20, 'actor_type' => 'user', 'actor_eligibility' => 'eligible']),
    ], observationBounds());

    expect($report['entries']['candidate_rows'])->toBe(2)
        ->and($report['entries']['accepted'])->toBe(2)
        ->and($report['observations']['windows_with_report_entries'])->toBe(2)
        ->and($report['browser_identity'])->toMatchArray([
            'multiple_recorded_accounts' => 1,
            'with_excluded_actor_evidence' => 1,
            'with_unresolved_actor_evidence' => 1,
            'with_impersonation_evidence' => 1,
        ]);
});

it('preserves missing browser, device and geography coverage without inventing sessions or users', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 1000, ['browser_id' => null, 'device' => null]),
        observationRow(2, 2000, ['browser_id' => 'bad', 'device' => 'unrecognized', 'country' => 'XX']),
    ], observationBounds());
    expect($report['entries']['accepted'])->toBe(2)
        ->and($report['entries']['without_valid_browser_id'])->toBe(2)
        ->and($report['entries']['by_device']['unknown'])->toBe(2)
        ->and($report['entries']['country_coverage'])->toBe(['recorded_code' => 0, 'unknown' => 2])
        ->and($report['observations']['windows_with_report_entries'])->toBe(0);
    expect($report['coverage']['vendor_consent'])->toBe('not_recorded_in_audit')
        ->and($report['coverage']['browser_to_signup_conversion'])->toBe('unavailable');
});

it('partitions bot, historical staff, impersonated, current excluded and unresolved rows explicitly', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 1000, ['device' => 'bot']),
        observationRow(2, 2000, ['actor_role' => 'moderator']),
        observationRow(3, 3000, ['impersonated' => true]),
        observationRow(4, 4000, ['actor_id' => 10, 'actor_type' => 'user', 'actor_eligibility' => 'excluded']),
        observationRow(5, 5000, ['actor_type' => 'user']),
        observationRow(6, 6000, ['actor_id' => 99, 'actor_type' => 'user']),
        observationRow(7, 7000, ['phase' => 'unexpected']),
        observationRow(8, 8000, ['entry_contract' => null]),
        observationRow(9, 9000, ['device' => 'desktop']),
    ], observationBounds());
    $entries = $report['entries'];
    expect($entries['accepted'])->toBe(1)
        ->and($entries['excluded_by_first_reason'])->toBe([
            'exit_sample' => 0, 'unsupported_entry' => 2, 'heuristic_bot' => 1,
            'historical_staff' => 1, 'impersonated' => 1,
            'current_ineligible_account' => 1, 'unresolved_actor' => 2,
        ])
        ->and(array_sum($entries['excluded_by_first_reason']) + $entries['accepted'])->toBe($entries['candidate_rows']);
});

it('does not let an exit bridge an inactivity gap', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 0),
        observationRow(2, 1700000, ['phase' => 'exit']),
        observationRow(3, 1800000),
    ], observationBounds());
    expect($report['observations']['windows_with_report_entries'])->toBe(2);
});

it('counts checkout contract page entries but never bridges windows with SDK or selection activity', function () {
    $rows = [
        observationRow(1, 0, ['action' => 'pricing.viewed', 'entry_contract' => CheckoutEvidencePolicy::CONTRACT]),
        observationRow(2, 1800000, ['action' => 'checkout.return_viewed', 'entry_contract' => CheckoutEvidencePolicy::CONTRACT]),
        observationRow(3, 1800001, ['action' => 'checkout.viewed', 'entry_contract' => 'checkout_view']),
        observationRow(4, 1800002, ['action' => 'pricing.viewed', 'entry_contract' => null]),
    ];
    foreach (array_diff(CheckoutEvidencePolicy::EVENTS, ['pricing.viewed', 'checkout.return_viewed']) as $index => $action) {
        $rows[] = observationRow($index + 10, 1700000, [
            'action' => $action, 'entry_contract' => CheckoutEvidencePolicy::CONTRACT,
            'actor_id' => 42, 'actor_type' => 'admin', 'actor_eligibility' => 'excluded',
        ]);
    }
    $report = (new BrowserObservationModel())->summarize($rows, observationBounds());

    expect($report['entries']['candidate_rows'])->toBe(4)
        ->and($report['entries']['accepted'])->toBe(3)
        ->and($report['entries']['by_contract'])->toBe([CheckoutEvidencePolicy::CONTRACT => 2, 'checkout_view' => 1])
        ->and($report['entries']['excluded_by_first_reason']['unsupported_entry'])->toBe(1)
        ->and($report['observations']['windows_with_report_entries'])->toBe(2)
        ->and($report['browser_identity']['with_excluded_actor_evidence'])->toBe(1)
        ->and($report['entries']['identity']['anonymous_unassigned'])->toBe(3);
});

it('declares 15, 30 and 60 minute model sensitivity instead of a true session count', function (int $idle, int $windows) {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 0), observationRow(2, 1200000), observationRow(3, 3900000),
    ], observationBounds(['idle_seconds' => $idle]));
    expect($report['observations']['windows_with_report_entries'])->toBe($windows)
        ->and($report['model']['idle_seconds'])->toBe($idle);
})->with([[900, 3], [1800, 2], [3600, 1]]);

it('splits at the declared maximum span even when entries stay frequent', function () {
    $rows = [];
    for ($i = 0; $i <= 48; $i++) {
        $rows[] = observationRow($i + 1, $i * 1800000);
    }
    $report = (new BrowserObservationModel())->summarize($rows, observationBounds(['idle_seconds' => 3600]));
    expect($report['observations']['windows_with_report_entries'])->toBe(2);
});

it('uses history for identity and first observed entry but reports only half-open requested entries', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 1000, ['path_family' => 'blog']),
        observationRow(2, 2000, ['actor_id' => 10, 'actor_type' => 'admin']),
        observationRow(3, 3000, ['actor_id' => 20, 'actor_type' => 'user', 'actor_eligibility' => 'eligible']),
        observationRow(4, 4000, ['path_family' => 'auth']),
        observationRow(5, 5000),
        observationRow(6, -1),
    ], observationBounds(['from_ms' => 3000, 'to_ms' => 5000]));
    expect($report['entries']['accepted'])->toBe(2)
        ->and($report['source']['outside_history_rows'])->toBe(2)
        ->and($report['browser_identity']['multiple_recorded_accounts'])->toBe(1)
        ->and($report['first_observed_entry_families'])->toBe(['blog' => 1])
        ->and($report['observations']['started_before_report'])->toBe(1)
        ->and($report['observations']['left_boundary_uncertain'])->toBe(1)
        ->and($report['observations']['right_boundary_uncertain'])->toBe(1)
        ->and($report['coverage']['prior_browser_history'])->toBe('unknown');
});

it('distinguishes modeled boundary lookback from complete lifetime history', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(1, 1800000),
    ], observationBounds(['from_ms' => 1800000]));
    expect($report['observations']['left_boundary_uncertain'])->toBe(0)
        ->and($report['coverage']['prior_browser_history'])->toBe('unknown')
        ->and($report['coverage']['unobserved_collection_gaps'])->toBe('unknown');
});

it('uses deterministic time and source ordering, finite output families and mixed device windows', function () {
    $report = (new BrowserObservationModel())->summarize([
        observationRow(2, 1000, ['device' => 'desktop', 'path_family' => '/forms/PRIVATE']),
        observationRow(1, 1000, ['path_family' => 'blog']),
    ], observationBounds());
    expect($report['first_observed_entry_families'])->toBe(['blog' => 1])
        ->and($report['entries']['by_path_family'])->toBe(['blog' => 1, 'other_or_unknown' => 1])
        ->and($report['observations']['by_device'])->toBe(['mixed' => 1]);
    $json = json_encode($report);
    foreach (['synthetic-browser', '/forms/', 'PRIVATE', 'actor_id', 'session_id'] as $private) {
        expect($json)->not->toContain($private);
    }
});

it('returns empty observed counts without inventing zero conversion or consent coverage', function () {
    $report = (new BrowserObservationModel())->summarize([], observationBounds());
    expect($report['entries']['accepted'])->toBe(0)
        ->and($report['coverage']['browser_to_signup_conversion'])->toBe('unavailable')
        ->and($report['coverage']['vendor_consent'])->toBe('not_recorded_in_audit');
});

it('rejects inconsistent duplicate source records rather than choosing one silently', function () {
    (new BrowserObservationModel())->summarize([
        observationRow(1, 0), observationRow(1, 1000),
    ], observationBounds());
})->throws(InvalidArgumentException::class);

it('rejects malformed projected actor identities instead of folding them into an account', function ($actor) {
    (new BrowserObservationModel())->summarize([
        observationRow(1, 0, ['actor_id' => $actor]),
    ], observationBounds());
})->with([['20'], [0], [-1], [[]]])->throws(InvalidArgumentException::class);

it('fails instead of returning a capped or invalid report', function (array $options) {
    (new BrowserObservationModel())->summarize([observationRow(1, 0), observationRow(2, 1)], observationBounds($options));
})->with([
    [['row_limit' => 1]],
    [['from_ms' => 3000, 'to_ms' => 2000]],
    [['history_from_ms' => 1]],
    [['to_ms' => 91 * 86400000]],
    [['idle_seconds' => 0]],
    [['max_span_seconds' => 1800, 'idle_seconds' => 3600]],
])->throws(InvalidArgumentException::class);
