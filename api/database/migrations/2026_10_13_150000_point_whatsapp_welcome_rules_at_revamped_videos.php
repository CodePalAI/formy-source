<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Points the WhatsApp welcome rules at the revamped how-to videos.
 *
 * The site replaced the ten how-to clips and removed the old files, so every
 * rule that still names one of them, whether seeded or set by an admin, moves
 * to the new file. A clip with a vertical cut moves to that cut, which fills a
 * phone screen in the WhatsApp chat; the rest move to the new landscape clip.
 * Any other video an admin chose is left alone.
 */
return new class () extends Migration {
    /** Old basename => new basename, under /video/how-to/. */
    private const MOVES = [
        'registration-form-from-scratch.0bd9faba' => 'registration-form-from-scratch-portrait.2f0fdb8e',
        'form-with-signature-from-template.0e88a373' => 'form-with-signature-from-template-portrait.e34ec0b3',
        'send-form-for-signature-whatsapp.5ce84484' => 'send-form-for-signature-whatsapp-portrait.45e799a4',
        'signing-round-rental-agreement.f99ec0b9' => 'signing-round-rental-agreement-portrait.a4005db5',
        'digital-health-declaration.2994ce03' => 'digital-health-declaration-portrait.a7fb725e',
        'view-responses-download-pdf.8057e9eb' => 'view-responses-download-pdf-portrait.52de5422',
        'publish-and-share-form.ca495ca8' => 'publish-and-share-form.f9d1b0ce',
        'conditional-logic-show-hide-field.c6ccd604' => 'conditional-logic-show-hide-field.47af6d48',
        'accessible-form-keyboard-check.730bd649' => 'accessible-form-keyboard-check.03fa42f4',
        'email-notification-new-response.a5704ed3' => 'email-notification-new-response.3942fd7a',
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

        DB::table('whatsapp_welcome_rules')->orderBy('id')->get(['id', 'video_url', 'poster_url'])
            ->each(static function (object $rule) use ($rewrite): void {
                $changes = array_filter([
                    'video_url' => $rewrite($rule->video_url),
                    'poster_url' => $rewrite($rule->poster_url),
                ], static fn (?string $value, string $column): bool => $value !== $rule->{$column}, ARRAY_FILTER_USE_BOTH);

                if ($changes !== []) {
                    DB::table('whatsapp_welcome_rules')->where('id', $rule->id)->update($changes);
                }
            });
    }
};
