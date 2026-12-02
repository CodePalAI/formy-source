<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Formy PDF feature — Phase 1 storage column.
 *
 * Adds a nullable `pdf_path` column to `form_submissions` so the
 * GenerateSubmissionPdfJob can persist the canonical, server-rendered PDF
 * file alongside the submission row. Idempotent (guarded by hasColumn) so
 * re-running migrations on environments where the column was added by a
 * previous patch wave is safe.
 */
return new class () extends Migration {
    public function up(): void
    {
        if (! Schema::hasColumn('form_submissions', 'pdf_path')) {
            Schema::table('form_submissions', function (Blueprint $table): void {
                $table->string('pdf_path', 500)->nullable()->after('meta');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('form_submissions', 'pdf_path')) {
            Schema::table('form_submissions', function (Blueprint $table): void {
                $table->dropColumn('pdf_path');
            });
        }
    }
};
