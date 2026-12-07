<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Storage for the protected-questionnaire privacy preset.
 *
 * A form owner who is asked "what happens to the answers people give me" today
 * has to assemble the reply from six unrelated toggles — IP tracking, drafts,
 * partial submissions, analytics, and the per-integration settings that decide
 * whether the answers themselves travel out by email or Slack. Getting one of
 * them wrong is silent, and the respondent is the one who pays for it.
 *
 * `privacy_preset` collapses that into a single decision with a defined
 * meaning. It is deliberately nullable with no default: null is "ordinary
 * collection", so every existing row keeps its current behaviour exactly, and
 * nothing about this migration is observable until an owner opts in.
 *
 * The preset masks the underlying toggles rather than overwriting them (see
 * App\Service\Privacy\FormPrivacyPolicy). That is why no data is rewritten
 * here: the owner's original choices stay on the row untouched, so turning the
 * preset off restores what they had instead of leaving them to reconstruct it
 * from memory.
 *
 * Retention is deliberately absent from this table. Forms already have
 * `submission_retention_value`/`_unit`, enforced by PurgeExpiredFormSubmissions
 * and motivated by the same law this preset serves. A second retention field
 * would be a second answer to "when is this deleted", and the failure mode of
 * two answers is that the more permissive one silently wins. The preset
 * requires that the existing window be set, rather than introducing a rival.
 *
 * What is stored here instead is the *disposition* when an owner consciously
 * chooses to keep answers indefinitely: who decided, and why. Indefinite
 * retention is legitimate and sometimes obligatory, but it should be a
 * recorded decision with a name attached rather than the default nobody chose.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('privacy_preset')->nullable()->index();

            // Only meaningful when the owner picked indefinite retention.
            $table->text('privacy_retention_justification')->nullable();
            $table->string('privacy_retention_owner')->nullable();

            // Provenance: when the current preset was activated, so a
            // submission can be read against the policy that was in force when
            // it was collected rather than the one in force when it is read.
            $table->timestamp('privacy_activated_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn([
                'privacy_preset',
                'privacy_retention_justification',
                'privacy_retention_owner',
                'privacy_activated_at',
            ]);
        });
    }
};
