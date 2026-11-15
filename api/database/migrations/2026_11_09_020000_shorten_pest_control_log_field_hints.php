<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Shortens two placeholders in the pest control log template, as the catalog
 * now reads, so they fit a phone-width field.
 *
 * ## Why a migration
 *
 * A single-line field on a 390 px screen shows about 30 Hebrew characters of
 * placeholder, and the catalog (`client/data/templates/content/*.json`) now keeps
 * every placeholder to one short example. This template has no Hebrew overlay for
 * its fields, so its page shows the stored row's structure, and the row was
 * seeded before the change: `SeedLocalTemplatesCommand` only inserts, and on a
 * template page the API row wins over the client fallback (`mergeWithFallback`).
 * Without this, /templates/pest-control-log-form-template keeps the long
 * placeholders in production while every new environment gets the short ones.
 *
 * ## What it touches
 *
 * Two whole string values in `structure`, each of which occurs once: the phone
 * field's placeholder becomes a sample number, and the re-entry field's becomes a
 * shorter example. The new values do not contain the old ones, so a second run
 * changes nothing, and a row an editor has changed since seeding keeps its
 * wording. `updated_at` is left alone: the change is to example text.
 */
return new class () extends Migration {
    /**
     * @var array<string, array<string, array<int, array{0: string, 1: string}>>>
     */
    public const REPLACEMENTS = [
        'pest-control-log-form-template' => [
            'structure' => [
                ['"מספר הטלפון של הלקוח"', '"050-123-4567"'],
                ['"למשל: כניסה מותרת לאחר 4 שעות ואוורור"', '"למשל: 4 שעות ואוורור לפני כניסה"'],
            ],
        ],
    ];

    public function up(): void
    {
        foreach (self::REPLACEMENTS as $slug => $columns) {
            $rows = DB::table('templates')->where('slug', $slug)->get(['id', ...array_keys($columns)]);

            foreach ($rows as $row) {
                $changes = [];

                foreach ($columns as $column => $pairs) {
                    $value = $row->{$column};

                    if (! is_string($value)) {
                        continue;
                    }

                    $replaced = str_replace(array_column($pairs, 0), array_column($pairs, 1), $value);

                    if ($replaced !== $value) {
                        $changes[$column] = $replaced;
                    }
                }

                if ($changes !== []) {
                    DB::table('templates')->where('id', $row->id)->update($changes);
                }
            }
        }
    }

    public function down(): void
    {
        // The old placeholders are in git history. Writing them back would undo a
        // correction, not a schema change.
    }
};
