<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Admin-editable email content, and an immutable history of it.
 *
 * Templates live in the database rather than in Blade files because the point
 * of this system is that the people who write the copy do not need a deploy to
 * change it. The catalog of *triggers* stays in code (see EmailTriggerRegistry)
 * — an agent adds a trigger in a reviewable PR — but the words are data.
 *
 * Content is stored per locale under one row instead of one row per language.
 * A template is a single editorial object: "the activation nudge" has one
 * audience, one trigger and one set of variables, and only its wording differs
 * by language. Splitting it per locale would let the Hebrew and English copies
 * drift into different templates with different variables, which is exactly the
 * bug this table exists to prevent.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('email_templates', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();

            // Stable identifier used by automations, code and the ledger. The
            // ledger stores this string rather than a foreign key so a message
            // sent last year still says which template produced it after the
            // template is deleted.
            $table->string('key')->unique();
            $table->string('name');
            $table->text('description')->nullable();

            $table->string('category')->index();

            // Which trigger this template is written against. Determines the
            // variables it may reference, and so what the validator checks.
            $table->string('trigger_key')->nullable()->index();

            $table->string('body_format')->default('blocks');

            // { "he": { "subject": ..., "preheader": ..., "blocks": [...] } }
            $table->json('content');

            $table->string('default_locale')->default('he');

            $table->string('from_name')->nullable();
            $table->string('from_email')->nullable();
            $table->string('reply_to')->nullable();

            // draft | active | archived. Only `active` may be sent, and moving
            // to `active` runs the validator.
            $table->string('status')->default('draft')->index();

            // Shipped with the product and referenced by key from code, as
            // opposed to created by an admin. The key of a system template is
            // immutable and the row cannot be deleted, because a trigger firing
            // against a missing key is a silent non-send.
            $table->boolean('is_system')->default(false);

            $table->unsignedInteger('version')->default(1);
            $table->timestamp('last_validated_at')->nullable();
            $table->json('validation_errors')->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('email_template_versions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('email_template_id')->constrained()->cascadeOnDelete();

            $table->unsignedInteger('version');
            $table->json('content');
            $table->string('body_format');
            $table->string('category');
            $table->string('trigger_key')->nullable();
            $table->string('status');

            // Why the change was made, when whoever made it bothered to say.
            $table->string('note')->nullable();

            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['email_template_id', 'version']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_template_versions');
        Schema::dropIfExists('email_templates');
    }
};
