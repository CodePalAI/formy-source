<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Expire AI request uploads retained for admin support.
 *
 * The file paths stay inside the completion context so no second attachment
 * table can drift from the request record, while this indexed timestamp gives
 * the hourly cleanup a cheap way to find files whose support window is over.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->timestamp('attachments_expire_at')->nullable()->index('ai_form_completions_attachments_expire_at_index');
        });
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropIndex('ai_form_completions_attachments_expire_at_index');
            $table->dropColumn('attachments_expire_at');
        });
    }
};
