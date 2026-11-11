<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Employee onboarding documents: the page images of a contract type's own
 * file (so the hire reads the real pages with their values placed on HR's
 * spots), and the document read that turns an organisation's form file into
 * a sub-form's fields.
 *
 * Additive only. `pages` holds storage keys and sizes, never content.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('employee_contract_types', function (Blueprint $table) {
            // [{number, path, width, height}] under employees/{workspace}/contract-types/{id}/pages/.
            $table->jsonb('pages')->nullable()->after('page_count');
        });

        Schema::table('employee_document_types', function (Blueprint $table) {
            // The ai_form_completions row reading the imported file, while it runs.
            $table->unsignedBigInteger('import_completion_id')->nullable()->after('import_status');
        });
    }

    public function down(): void
    {
        Schema::table('employee_document_types', function (Blueprint $table) {
            $table->dropColumn('import_completion_id');
        });

        Schema::table('employee_contract_types', function (Blueprint $table) {
            $table->dropColumn('pages');
        });
    }
};
