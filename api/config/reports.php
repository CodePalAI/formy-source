<?php

/*
|--------------------------------------------------------------------------
| Original data reports (SEO + GEO plan item #39)
|--------------------------------------------------------------------------
|
| The cohort floors every published cell of a data report must clear. They
| are deliberately not read from the environment: lowering one is a reviewed
| code change, never a production variable. `formy:signing-report-dataset`
| can raise them for a run, never lower them. docs/reports/README.md is the
| runbook and docs/reports/signing-report-methodology.md the definitions.
|
*/

return [
    'signing' => [
        // Distinct workspaces behind every published cell.
        'min_workspaces' => 50,
        // Events (signatures, forms) behind every published event cell.
        'min_events' => 1000,
        // The largest share of a cell's events one workspace may contribute.
        'max_workspace_share' => 0.25,
        // A report covers at most one year.
        'max_period_days' => 366,
        // /privacy-policy §15 (in force 1 December 2026) allows statistics only
        // from activity on or after this day. Moving it earlier needs a policy
        // change first.
        'earliest_activity' => '2026-12-01',
        // The editions Tomer approved, by slug, and the exact period each may
        // count ('to' is the day after the last, Israel time). The command
        // refuses every other slug and period, so a run can only produce an
        // approved edition. Mirrored in client/lib/reports/signing-report.js
        // (APPROVED_REPORT_EDITIONS); add an edition on both sides, reviewed.
        // signing-2027-q1: Tomer's decision of 2026-11-16, run in early April
        // 2027 by Tomer or an engineer he names (docs/reports/README.md).
        'approved_editions' => [
            'signing-2027-q1' => ['from' => '2027-01-01', 'to' => '2027-04-01'],
        ],
        // Per statement, inside the read-only snapshot.
        'statement_timeout_seconds' => 120,
    ],
];
