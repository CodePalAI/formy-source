<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     *
     * @return void
     */
    public function run()
    {
        // \App\Models\User::factory(10)->create();

        // Formy patch (Phase 0): env-guarded local bootstrap.
        // Registered here as the single upstream-file edit in Phase 0; tracked in PATCHES.md.
        if (filter_var(env('FORMY_LOCAL_SEED', false), FILTER_VALIDATE_BOOLEAN)) {
            $this->call(FormyLocalSeeder::class);
        }
    }
}
