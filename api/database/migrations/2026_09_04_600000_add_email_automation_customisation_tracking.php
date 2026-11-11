<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Records that an admin has edited a shipped automation.
 *
 * The importer rewrites every field of a `is_system` journey from its JSON
 * file. That is correct for a deployment — the file is the source of truth —
 * and destructive for anyone who used the admin screen the importer's own
 * documentation invites them to use. Without a marker, the next deploy silently
 * reverts their work and the only evidence is an email that stops arriving.
 *
 * `customized_at` is that marker: set on admin edit, checked by the importer,
 * and cleared when the shipped definition is deliberately restored.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('email_automations', function (Blueprint $table) {
            $table->timestamp('customized_at')->nullable()->after('is_system');
            $table->foreignId('customized_by')->nullable()->after('customized_at')
                ->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('email_automations', function (Blueprint $table) {
            $table->dropConstrainedForeignId('customized_by');
            $table->dropColumn('customized_at');
        });
    }
};
