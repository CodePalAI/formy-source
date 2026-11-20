<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Points the WhatsApp welcome rules at the screen-only cuts of the ten how-to
 * videos.
 *
 * Each how-to video was re-cut without its generated opening and closing
 * scenes: a title card, the same product recording and an end card, read by a
 * new synthetic voice. Every rule that still names a replaced cut, whether
 * seeded or set by an admin, moves to the new cut of the same video in the
 * same orientation, and each column moves on its own: a poster an admin chose
 * for a replaced cut stays. The sentence stays too, because the video still
 * shows the same thing. A rule an admin pointed at any other video is left
 * alone. The replaced vertical cuts stay served for a release
 * (how-to-videos.test.ts), so a welcome that names one while the client and
 * the API roll out still plays.
 */
return new class () extends Migration {
    /** Replaced cut => its screen-only cut, under /video/how-to/. */
    private const MOVES = [
        'registration-form-from-scratch-portrait.2f0fdb8e' => 'registration-form-from-scratch-portrait.9025d7ee',
        'form-with-signature-from-template-portrait.e34ec0b3' => 'form-with-signature-from-template-portrait.f9c21ea6',
        'send-form-for-signature-whatsapp-portrait.45e799a4' => 'send-form-for-signature-whatsapp-portrait.d54ab750',
        'signing-round-rental-agreement-portrait.a4005db5' => 'signing-round-rental-agreement-portrait.d6575403',
        'digital-health-declaration-portrait.a7fb725e' => 'digital-health-declaration-portrait.a7fbc589',
        'view-responses-download-pdf-portrait.52de5422' => 'view-responses-download-pdf-portrait.f14d508b',
        'registration-form-from-scratch.9219cecc' => 'registration-form-from-scratch.4e0dbbe1',
        'form-with-signature-from-template.f74a7fd6' => 'form-with-signature-from-template.95b7eeb8',
        'send-form-for-signature-whatsapp.15d1d5a8' => 'send-form-for-signature-whatsapp.d661bd00',
        'signing-round-rental-agreement.a9bd8aaa' => 'signing-round-rental-agreement.fa181ccc',
        'digital-health-declaration.c64a765c' => 'digital-health-declaration.83d5c050',
        'publish-and-share-form.f9d1b0ce' => 'publish-and-share-form.c5c043fe',
        'view-responses-download-pdf.3ae35aaa' => 'view-responses-download-pdf.62b7a720',
        'conditional-logic-show-hide-field.47af6d48' => 'conditional-logic-show-hide-field.abc662eb',
        'accessible-form-keyboard-check.03fa42f4' => 'accessible-form-keyboard-check.3546811f',
        'email-notification-new-response.3942fd7a' => 'email-notification-new-response.7b5c5534',
    ];

    public function up(): void
    {
        $this->move(self::MOVES);
    }

    public function down(): void
    {
        $this->move(array_flip(self::MOVES));
    }

    /** @param  array<string, string>  $moves */
    private function move(array $moves): void
    {
        $replace = [];
        foreach ($moves as $from => $to) {
            foreach (['mp4', 'jpg'] as $extension) {
                $replace["/video/how-to/{$from}.{$extension}"] = "/video/how-to/{$to}.{$extension}";
            }
        }
        // Whole path segments only, at the end of a site path or a full URL.
        $rewrite = static function (?string $url) use ($replace): ?string {
            if ($url === null) {
                return null;
            }
            foreach ($replace as $from => $to) {
                if (str_ends_with($url, $from)) {
                    return substr($url, 0, -strlen($from)).$to;
                }
            }

            return $url;
        };

        $rules = DB::table('whatsapp_welcome_rules')->orderBy('id')->get(['id', 'match_key', 'video_url', 'poster_url']);
        $moved = 0;
        foreach ($rules as $rule) {
            $changes = array_filter([
                'video_url' => $rewrite($rule->video_url),
                'poster_url' => $rewrite($rule->poster_url),
            ], static fn (?string $value, string $column): bool => $value !== $rule->{$column}, ARRAY_FILTER_USE_BOTH);
            if ($changes === []) {
                continue;
            }

            DB::table('whatsapp_welcome_rules')->where('id', $rule->id)->update($changes);
            $moved++;
            // The deploy log says what each moved rule sends now, so production
            // can be checked without opening the backoffice.
            Log::info(match (true) {
                isset($changes['video_url'], $changes['poster_url']) => "WhatsApp welcome: the {$rule->match_key} rule now sends {$changes['video_url']}, with its poster",
                isset($changes['video_url']) => "WhatsApp welcome: the {$rule->match_key} rule now sends {$changes['video_url']}; its poster is left as it is",
                default => "WhatsApp welcome: the {$rule->match_key} rule now shows the poster {$changes['poster_url']}; its video is left as it is",
            });
        }

        Log::info("WhatsApp welcome: {$moved} of {$rules->count()} rules named a replaced how-to cut and were moved; the others are left as they are");
    }
};
