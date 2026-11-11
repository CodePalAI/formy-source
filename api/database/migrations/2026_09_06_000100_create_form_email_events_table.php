<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('form_email_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_id')->constrained('forms')->cascadeOnDelete();
            $table->string('event_key');
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();
            $table->unique(['form_id', 'event_key']);
        });

        // Existing responses are not new lifecycle milestones. In particular,
        // editing an old first response must not start a congratulations run.
        DB::table('form_email_events')->insertUsing(
            ['form_id', 'event_key', 'created_at', 'updated_at', 'processed_at'],
            DB::table('form_submissions')
                ->where('status', 'completed')
                ->whereIn('form_id', DB::table('forms')->select('id'))
                ->selectRaw("form_id, 'form.first_submission', MIN(created_at), MIN(created_at), CURRENT_TIMESTAMP")
                ->groupBy('form_id'),
        );
    }

    public function down(): void
    {
        Schema::dropIfExists('form_email_events');
    }
};
