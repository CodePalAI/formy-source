<?php

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

it('migrates evidence skeleton tables up and down on sqlite', function () {
    foreach ([
        'evidence_requests',
        'evidence_objects',
        'evidence_outbox',
        'evidence_capture_leases',
        'evidence_deliveries',
        'evidence_control_changes',
        'evidence_step_ups',
        'admin_security_keys',
        'evidence_holds',
        'evidence_status_notices',
        'evidence_incident_notices',
        'evidence_legacy_snapshots',
        'evidence_legacy_leaves',
    ] as $table) {
        expect(Schema::hasTable($table))->toBeTrue();
    }

    expect(Schema::hasColumns('forms', ['signing_evidence_profile', 'signing_signer_capacity']))->toBeTrue()
        ->and(Schema::hasColumns('evidence_requests', ['deletion_requested_at', 'deletion_reason_code', 'deletion_requested_by']))->toBeTrue();

    // Roll back through the first evidence migration, however many newer
    // migrations have landed since. `--step` walks the order used here.
    $steps = DB::table('migrations')->orderByDesc('batch')->orderByDesc('migration')->pluck('migration')
        ->search('2026_09_25_000000_create_evidence_tables') + 1;
    Artisan::call('migrate:rollback', ['--step' => $steps, '--force' => true]);

    expect(Schema::hasTable('evidence_requests'))->toBeFalse()
        ->and(Schema::hasColumn('forms', 'signing_evidence_profile'))->toBeFalse();

    Artisan::call('migrate', ['--force' => true]);

    expect(Schema::hasTable('evidence_requests'))->toBeTrue()
        ->and(Schema::hasColumn('forms', 'signing_evidence_profile'))->toBeTrue();
});
