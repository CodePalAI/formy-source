<?php

namespace App\Service\Fireberry\Returns;

use App\Models\Fireberry\FireberryReturn;
use App\Models\Forms\FillLink;

/**
 * The timeline note on the card: what was filled in, by whom, sent by whom.
 * Fireberry renders note text as HTML, so every value is escaped.
 */
final class ReturnNote
{
    public static function html(FillLink $link, FireberryReturn $return): string
    {
        $e = static fn (?string $value): string => htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $title = $e($link->form?->title ?? 'טופס');
        $who = trim((string) $link->recipient_name);
        $filled = collect((array) $return->targets)->flatMap(fn ($t) => (array) ($t['fields'] ?? []))
            ->filter(fn ($f) => in_array($f['action'] ?? null, ['filled', 'pending'], true))
            ->count();
        $when = ($link->completed_at ?? now())->timezone('Asia/Jerusalem')->format('d.m.Y H:i');

        $verb = $link->submission?->is_signed ? 'מולא ונחתם' : 'מולא';
        $first = $who !== ''
            ? sprintf('<strong>%s</strong> %s על ידי %s', $title, $verb, $e($who))
            : sprintf('<strong>%s</strong> %s', $title, $verb);

        $details = array_filter([
            $link->sent_by_name ? 'נשלח מ-Formy על ידי ' . $e($link->sent_by_name) : 'נשלח מ-Formy',
            $e($when),
            $filled > 0 ? ($filled === 1 ? 'שדה אחד עודכן בכרטיס' : $filled . ' שדות עודכנו בכרטיס') : null,
        ]);

        return '<p>' . $first . '</p><p>' . implode(' · ', $details) . '</p>';
    }
}
