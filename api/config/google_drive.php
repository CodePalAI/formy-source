<?php

/*
|--------------------------------------------------------------------------
| Google Drive integration
|--------------------------------------------------------------------------
|
| `enabled` is the kill switch, and defaults to FALSE on purpose. The
| integration writes files into a customer's own Drive, which is an external
| side effect nobody can undo from here — so a bad rollout has to be stoppable
| without a code revert, and without disabling Google entirely, which would
| take Sheets and Google sign-in down with it.
|
| The registry entry names this key as its `deployment_flag`, so an install
| where the flag is off never offers the integration at all
| (FormIntegration::getAllIntegrations filters it out), and an integration
| already created stops running.
|
*/

return [
    'enabled' => (bool) env('GOOGLE_DRIVE_INTEGRATION_ENABLED', false),

    // Enable only after the additive migration and compatible workers ship.
    'delivery_receipts_enabled' => (bool) env('GOOGLE_DRIVE_DELIVERY_RECEIPTS_ENABLED', false),
    'delivery_max_retries' => 3,
    'delivery_retry_seconds' => [60, 300, 1800],
    'delivery_lease_seconds' => 300,
    'delivery_payload_days' => 14,
];
