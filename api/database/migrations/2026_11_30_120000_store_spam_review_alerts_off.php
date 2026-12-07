<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * "Review needed" spam alerts start off everywhere, production included.
 *
 * Nothing stored already means off; this writes the off record explicitly so
 * the admin console shows a deliberate state, and never overwrites a choice an
 * admin has already made.
 */
return new class () extends Migration {
    private const KEY = 'spam_review_alerts';

    public function up(): void
    {
        DB::table('settings')->insertOrIgnore([
            'key' => self::KEY,
            'value' => json_encode(['enabled' => false, 'set_by_id' => null, 'set_by_name' => null, 'set_at' => null]),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function down(): void
    {
        // Only the record this migration wrote; an admin's own choice stays.
        $row = DB::table('settings')->where('key', self::KEY)->first();
        if ($row && (json_decode((string) $row->value, true)['set_at'] ?? null) === null) {
            DB::table('settings')->where('id', $row->id)->delete();
        }
    }
};
