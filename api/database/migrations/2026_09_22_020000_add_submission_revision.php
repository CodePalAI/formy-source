<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        DB::statement('ALTER TABLE form_submissions ADD COLUMN submission_revision BIGINT NOT NULL DEFAULT 1 CHECK (submission_revision BETWEEN 1 AND 9007199254740991)');
    }

    public function down(): void
    {
        Schema::table('form_submissions', function (Blueprint $table): void {
            $table->dropColumn('submission_revision');
        });
    }
};
