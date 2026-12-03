<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The emailed links of "שמירה והמשך אחר כך".
 *
 * A link reopens one saved draft (a partial `form_submissions` row) on any
 * device. Only a hash of its token is stored, so a database read cannot
 * reopen anybody's answers; the address it went to is encrypted, and wiped
 * once the draft is sent. One draft has at most one live link: saving again
 * to the same address keeps it, another address replaces it. The row
 * outlives its expiry by a while, so an old link still says "expired" rather
 * than "no such link"; a draft that only its link kept alive goes with it.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('form_resume_links', function (Blueprint $table): void {
            $table->ulid('id')->primary();
            $table->foreignId('form_id')->constrained('forms')->cascadeOnDelete();
            $table->foreignId('form_submission_id')->constrained('form_submissions')->cascadeOnDelete();
            $table->char('token_hash', 64)->unique();
            $table->text('email')->nullable();
            // Where the respondent was: {page, history}. Restored only while the
            // form's definition is the one they saved against.
            $table->json('position')->nullable();
            // Set when this save created the draft on a form that does not keep
            // partial responses anyway: the draft then exists only for the link
            // and goes when the link does. Inherited by a replacing link.
            $table->boolean('owns_draft')->default(false);
            $table->timestamp('expires_at')->index();
            $table->timestamp('opened_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->string('revoked_reason', 20)->nullable();
            $table->timestamps();

            $table->index(['form_submission_id', 'revoked_at']);
            $table->index(['form_id', 'expires_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('form_resume_links');
    }
};
