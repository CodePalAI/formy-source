<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Which account a platform message went to.
 *
 * Every earlier delivery belonged to a workspace (a signing invitation, a code,
 * a form notification). The WhatsApp welcome is Formy writing to its own
 * account holder, so its ledger row names the user instead. Kept when the
 * account is deleted only as a null, like the workspace link beside it.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('messaging_deliveries', function (Blueprint $table) {
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->index(['user_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::table('messaging_deliveries', function (Blueprint $table) {
            $table->dropIndex(['user_id', 'created_at']);
            $table->dropConstrainedForeignId('user_id');
        });
    }
};
