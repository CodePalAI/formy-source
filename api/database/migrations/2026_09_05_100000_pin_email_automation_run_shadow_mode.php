<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('email_automation_runs', function (Blueprint $table) {
            $table->boolean('is_shadow')->default(false);
        });

        $sentRuns = DB::table('email_messages')
            ->whereNotNull('email_automation_run_id')
            ->whereNotNull('sent_at')
            ->select('email_automation_run_id');
        $shadowRuns = DB::table('email_messages')
            ->whereNotNull('email_automation_run_id')
            ->where('status', 'shadow')
            ->select('email_automation_run_id');

        // The old schema did not preserve enrollment mode. A paused journey
        // may have been a simulation; only an actual send without shadow
        // history proves a legacy run was live. Ambiguous runs stay simulated.
        DB::table('email_automation_runs')->where(function ($query) use ($sentRuns, $shadowRuns) {
            $query->whereNotIn('id', $sentRuns)
                ->orWhereIn('id', $shadowRuns)
                ->orWhereIn('email_automation_id', DB::table('email_automations')->where('status', 'shadow')->select('id'));
        })->update(['is_shadow' => true]);
    }

    public function down(): void
    {
        Schema::table('email_automation_runs', function (Blueprint $table) {
            $table->dropColumn('is_shadow');
        });
    }
};
