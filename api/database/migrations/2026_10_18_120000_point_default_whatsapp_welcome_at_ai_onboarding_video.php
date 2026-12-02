<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Welcomes a new account with the AI onboarding video.
 *
 * The default rule, the one every account without a more specific rule lands
 * on, sends the vertical cut of "create a form with AI and change it in a
 * chat" instead of "build a registration form from scratch". The video, its
 * poster and the sentence that describes it move together, and only while the
 * rule still holds what the seed and the 2026_10_13 move gave it: a rule an
 * admin changed in the backoffice is the admin's, and keeps every column, so
 * a sentence is never left describing a video it no longer sends. The intent
 * and template rules keep their own videos.
 */
return new class () extends Migration {
    private const REGISTRATION = [
        'video_url' => '/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4',
        'poster_url' => '/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.jpg',
        'topic' => 'בונים טופס הרשמה מאפס ומשתפים אותו',
    ];

    private const AI_ONBOARDING = [
        'video_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.mp4',
        'poster_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.jpg',
        'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
    ];

    public function up(): void
    {
        $this->move(self::REGISTRATION, self::AI_ONBOARDING);
    }

    public function down(): void
    {
        $this->move(self::AI_ONBOARDING, self::REGISTRATION);
    }

    /**
     * @param  array<string, string>  $from
     * @param  array<string, string>  $to
     */
    private function move(array $from, array $to): void
    {
        $query = DB::table('whatsapp_welcome_rules')->where('is_default', true);
        foreach ($from as $column => $value) {
            $query->where($column, $value);
        }

        // The deploy log says which video the default rule sends now, so
        // production can be checked without opening the backoffice.
        Log::info($query->update($to) > 0
            ? "WhatsApp welcome: the default rule now sends {$to['video_url']}, with its poster and topic"
            : "WhatsApp welcome: the default rule does not hold {$from['video_url']} with its poster and topic, so it is left as it is");
    }
};
