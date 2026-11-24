<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Attribute completions to the requesting user.
 *
 * Reading a completion back was authorised purely by IP match. That is fine for
 * the anonymous landing-page form generator, but a formula completion echoes
 * the form's field names and ids, and colleagues behind one office NAT share an
 * IP. Recording the owner lets authenticated completions be authorised by
 * identity instead.
 *
 * Nullable, because the public form generator legitimately has no user.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->foreignId('user_id')->nullable()->after('type')->constrained()->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('user_id');
        });
    }
};
