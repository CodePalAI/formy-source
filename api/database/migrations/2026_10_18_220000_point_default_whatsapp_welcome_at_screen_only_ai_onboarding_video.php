<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Welcomes a new account with the screen-only cut of the AI onboarding video.
 *
 * The same video, re-cut without its generated opening and closing scenes:
 * a title card, the product recording and an end card. The default rule
 * sends the new vertical cut with its own poster; the sentence that describes
 * it stays, because the video still shows the same thing. As in
 * 2026_10_18_120000, the rule moves only while it still holds the cut, poster
 * and sentence that migration gave it: a rule an admin changed in the
 * backoffice is the admin's, and keeps every column. The old cut stays served
 * for a release (how-to-videos.test.ts), so a welcome that names it still
 * plays.
 */
return new class () extends Migration {
    private const AI_ONBOARDING = [
        'video_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.mp4',
        'poster_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.jpg',
        'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
    ];

    private const SCREEN_ONLY = [
        'video_url' => '/video/how-to/create-form-with-ai-portrait.42da57f3.mp4',
        'poster_url' => '/video/how-to/create-form-with-ai-portrait.42da57f3.jpg',
        'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
    ];

    public function up(): void
    {
        $this->move(self::AI_ONBOARDING, self::SCREEN_ONLY);
    }

    public function down(): void
    {
        $this->move(self::SCREEN_ONLY, self::AI_ONBOARDING);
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
