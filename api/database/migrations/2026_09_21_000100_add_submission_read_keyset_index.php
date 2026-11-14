<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public $withinTransaction = false;

    public function up(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('CREATE INDEX CONCURRENTLY form_submissions_scoped_read_index ON form_submissions (form_id, status, id)');
            DB::statement('CREATE INDEX CONCURRENTLY form_submissions_time_read_index ON form_submissions (form_id, status, created_at, id)');

            return;
        }
        Schema::table('form_submissions', function (Blueprint $table): void {
            $table->index(['form_id', 'status', 'id'], 'form_submissions_scoped_read_index');
            $table->index(['form_id', 'status', 'created_at', 'id'], 'form_submissions_time_read_index');
        });
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX CONCURRENTLY form_submissions_time_read_index');
            DB::statement('DROP INDEX CONCURRENTLY form_submissions_scoped_read_index');

            return;
        }
        Schema::table('form_submissions', function (Blueprint $table): void {
            $table->dropIndex('form_submissions_time_read_index');
            $table->dropIndex('form_submissions_scoped_read_index');
        });
    }
};
