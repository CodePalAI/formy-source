<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * What the WhatsApp welcome sends, per reason the account came.
 *
 * One rule per intent (and per template, for the templates with a tutorial of
 * their own), each a tutorial video plus the one sentence that finishes "a
 * short tutorial video that shows how to …". Matching is most specific first:
 * an exact template, then the intent, then the default.
 *
 * `match_key` makes "one rule per intent and template" a constraint rather than
 * a habit (Postgres treats null template slugs as distinct, so the pair alone
 * cannot be unique). The default rule is the floor every account lands on, so
 * there is exactly one and it can be neither switched off nor deleted.
 *
 * Videos are site paths resolved against the public app URL when a message is
 * built, so the seed is the same in every environment.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('whatsapp_welcome_rules', function (Blueprint $table) {
            $table->id();
            $table->string('intent', 20);
            $table->string('template_slug', 160)->nullable();
            $table->string('match_key', 200)->unique();
            $table->string('topic', 120);
            $table->string('video_url', 2048);
            $table->string('poster_url', 2048)->nullable();
            $table->string('continue_path', 255);
            $table->boolean('enabled')->default(true);
            $table->boolean('is_default')->default(false);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        // Exactly one default rule. A partial index, because a plain unique
        // index on a boolean would also allow only one non-default rule.
        // MySQL and MariaDB have no partial indexes; there the model's own
        // guard (WhatsappWelcomeRule) is what keeps the default single.
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement('CREATE UNIQUE INDEX whatsapp_welcome_rules_one_default ON whatsapp_welcome_rules (is_default) WHERE is_default');
        }

        $now = now();
        $video = static fn (string $basename): array => [
            'video_url' => "/video/how-to/{$basename}.mp4",
            'poster_url' => "/video/how-to/{$basename}.jpg",
        ];
        $rows = [
            ['intent' => 'default', 'template_slug' => null, 'topic' => 'בונים טופס הרשמה מאפס ומשתפים אותו',
                ...$video('registration-form-from-scratch.0bd9faba'), 'continue_path' => 'forms/create', 'is_default' => true],
            ['intent' => 'template', 'template_slug' => null, 'topic' => 'מתחילים מתבנית מוכנה ומפרסמים אותה',
                ...$video('form-with-signature-from-template.0e88a373'), 'continue_path' => 'forms/create?template={template}'],
            ['intent' => 'template', 'template_slug' => 'health-declaration-form-template',
                'topic' => 'מכינים הצהרת בריאות דיגיטלית שההורים חותמים עליה מהטלפון',
                ...$video('digital-health-declaration.2994ce03'), 'continue_path' => 'forms/create?template={template}'],
            ['intent' => 'template', 'template_slug' => 'rental-agreement-form-template',
                'topic' => 'מגדירים חוזה שכירות ששני הצדדים חותמים עליו מרחוק',
                ...$video('signing-round-rental-agreement.f99ec0b9'), 'continue_path' => 'forms/create?template={template}'],
            ['intent' => 'template', 'template_slug' => 'work-completion-confirmation-form-template',
                'topic' => 'יוצרים אישור ביצוע עבודה עם חתימה של הלקוח',
                ...$video('form-with-signature-from-template.0e88a373'), 'continue_path' => 'forms/create?template={template}'],
            ['intent' => 'signing', 'template_slug' => null,
                'topic' => 'שולחים טופס לחתימה בוואטסאפ, והלקוח חותם באצבע מהטלפון',
                ...$video('send-form-for-signature-whatsapp.5ce84484'), 'continue_path' => 'forms/create'],
            ['intent' => 'invited', 'template_slug' => null, 'topic' => 'רואים את התשובות שהגיעו ומורידים אותן כ-PDF',
                ...$video('view-responses-download-pdf.8057e9eb'), 'continue_path' => 'home'],
        ];

        DB::table('whatsapp_welcome_rules')->insert(array_map(static fn (array $row): array => [
            'is_default' => false,
            ...$row,
            'match_key' => $row['intent'].':'.($row['template_slug'] ?? '*'),
            'enabled' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ], $rows));
    }

    public function down(): void
    {
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement('DROP INDEX IF EXISTS whatsapp_welcome_rules_one_default');
        }

        Schema::dropIfExists('whatsapp_welcome_rules');
    }
};
