<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The capability behind one guest conversion.
 *
 * A guest has no account, so reading a result back used to fall to the IP
 * address it came from - shared by everyone behind a carrier's NAT or an
 * office's router. A guest conversion is instead read with a random token
 * handed out once; only its hash is stored here, beside the completion it
 * opens, how long it opens it for, and the hashed IP and device the daily
 * limits were charged to. The row is deleted when the claim window closes.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->boolean('guest')->default(false);
            $table->index(['guest', 'status'], 'ai_form_completions_guest_status_index');
        });

        Schema::create('ai_guest_sessions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('ai_form_completion_id')->unique()->constrained('ai_form_completions')->cascadeOnDelete();
            $table->char('token_hash', 64)->unique();
            $table->char('device_hash', 64)->nullable()->index();
            $table->char('ip_hash', 64)->index();
            $table->string('consent_version', 32);
            // The day the daily limits were charged to, so a refund lands on
            // the same day even when the job finishes after midnight.
            $table->date('charged_on');
            $table->timestamp('expires_at')->index();
            $table->timestamp('claimable_until')->index();
            $table->foreignId('claimed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('claimed_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_guest_sessions');

        Schema::table('ai_form_completions', function (Blueprint $table) {
            $table->dropIndex('ai_form_completions_guest_status_index');
            $table->dropColumn('guest');
        });
    }
};
