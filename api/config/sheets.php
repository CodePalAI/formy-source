<?php

return [
    // Enable only after all API/queue readers understand the v2 discriminator.
    'receipts_enabled' => (bool) env('SHEETS_RECEIPTS_ENABLED', false),
    // Requires a separately verified, test-owned live Google migration.
    'column_removal_enabled' => (bool) env('SHEETS_COLUMN_REMOVAL_ENABLED', false),
    'drive_links_enabled' => (bool) env('SHEETS_DRIVE_LINKS_ENABLED', false),
    'compatible_workers' => (bool) env('SHEETS_COMPATIBLE_WORKERS', false),
    'max_outstanding_markers' => 100,
    'metadata_character_limit' => 30000,
    'migration_row_limit' => 20000,
];
