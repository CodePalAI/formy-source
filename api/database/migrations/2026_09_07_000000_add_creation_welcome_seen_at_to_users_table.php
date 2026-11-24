<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('creation_welcome_seen_at')->nullable();
        });

        // Backfilled, unlike the guided tours. The welcome this column gates is
        // "you have never made a form here" — a claim that is simply false for
        // anyone who already has one, and confetti aimed at a long-standing
        // account reads as a bug rather than a greeting. `has_forms` spans every
        // workspace the user can reach, so the backfill does too.
        DB::table('users')
            ->whereExists(function ($query) {
                $query->select(DB::raw(1))
                    ->from('user_workspace')
                    ->join('forms', 'forms.workspace_id', '=', 'user_workspace.workspace_id')
                    ->whereColumn('user_workspace.user_id', 'users.id');
            })
            ->update(['creation_welcome_seen_at' => now()]);
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('creation_welcome_seen_at');
        });
    }
};
