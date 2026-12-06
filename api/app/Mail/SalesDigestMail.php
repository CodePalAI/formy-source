<?php

namespace App\Mail;

use App\Service\Sales\SalesDigest;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * The morning list of accounts that showed buying intent yesterday.
 *
 * Goes to Formy's own sales mailbox, never to a customer.
 */
class SalesDigestMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(public array $digest)
    {
    }

    /**
     * Names, sources and form titles are typed by whoever signs up, and this
     * view is Markdown: left alone, `[פרטים](https://…)` in a name becomes a
     * working link in the founder's inbox next to the real one.
     */
    public static function md(?string $value): string
    {
        // A zero-width space keeps the renderer's autolinker from turning a
        // bare address into a link. `<` and `>` are left to Blade, which turns
        // them into entities that cannot open a tag.
        $value = str_ireplace(['://', 'www.'], [":\u{200B}//", "www\u{200B}."], (string) $value);

        return preg_replace('/([\\\\`*_\[\]{}()#+\-.!|~])/u', '\\\\$1', (string) $value);
    }

    /** How far a buyer got toward paying, in the founder's words. */
    public const STAGES = [
        'pricing.viewed' => 'דף המחירים',
        'checkout.plan_selected' => 'בחר מסלול',
        'checkout.open_requested' => 'ביקש לפתוח תשלום',
        'checkout.opened' => 'דף התשלום נפתח',
        'checkout.closed' => 'סגר את דף התשלום',
        'checkout.failed' => 'התשלום נכשל',
    ];

    public static function endsIn(int $days, ?string $time = null): string
    {
        return match (true) {
            $days <= 0 => 'מסתיים היום'.($time ? ' ב-'.$time : ''),
            $days === 1 => 'מסתיים מחר',
            default => "מסתיים בעוד {$days} ימים",
        };
    }

    public static function endedAgo(int $days): string
    {
        return match (true) {
            $days <= 0 => 'הסתיים היום',
            $days === 1 => 'הסתיים אתמול',
            default => "הסתיים לפני {$days} ימים",
        };
    }

    /**
     * The other things the digest knows about an account listed higher up,
     * as one line tail. Only `plan` is typed outside Formy and is escaped;
     * the review link is Formy's own.
     */
    public static function notes(array $also): string
    {
        return collect($also)->map(fn (array $signal) => ' · '.match ($signal['kind']) {
            'trials_ended' => "ניסיון {$signal['tier']} ".self::endedAgo((int) $signal['days_ago']).' בלי מנוי',
            'discount_requests' => 'בקשת הנחה ל'.($signal['type'] === 'student' ? 'סטודנט/ית' : 'עמותה')." ממתינה ([לבדיקה]({$signal['review_url']}))",
            'checkout_interest' => 'הכי רחוק בתשלום: '.(self::STAGES[$signal['furthest']] ?? self::md($signal['furthest']))
                .($signal['plan'] ? ' ('.self::md($signal['plan']).')' : ''),
            'trials_ending' => "ניסיון {$signal['tier']} ".self::endsIn((int) $signal['days_left'], $signal['ends_time'] ?? null),
            'near_quota' => "{$signal['used']} מתוך {$signal['allowance']} מסמכים חתומים החודש",
            'trials_started' => $signal['after_wall']
                ? "אחרי החסימה התחיל ניסיון {$signal['tier']} עד {$signal['ends_at']}, לא להציע תשלום עכשיו"
                : "התחיל ניסיון {$signal['tier']} עד {$signal['ends_at']}",
            'signups' => 'הרשמה חדשה'.(! empty($signal['duplicate_of']) ? " · חשבון כפול? דומה ל-#{$signal['duplicate_of']}" : ''),
            default => '',
        })->filter(fn (string $note) => $note !== ' · ')->implode('');
    }

    private function escaped(array $digest): array
    {
        foreach (SalesDigest::SECTIONS as $section) {
            $digest[$section] = array_map(function (array $row) {
                foreach (['name', 'email', 'source', 'plan', 'organization'] as $key) {
                    if (isset($row[$key]) && is_string($row[$key])) {
                        $row[$key] = self::md($row[$key]);
                    }
                }
                if (isset($row['forms']) && is_array($row['forms'])) {
                    $row['forms'] = array_map(fn ($title) => self::md((string) $title), $row['forms']);
                }
                $row['notes'] = self::notes($row['also'] ?? []);

                return $row;
            }, $digest[$section] ?? []);
        }

        return $digest;
    }

    public function build()
    {
        $signups = $this->digest['signup_count'] ?? count($this->digest['signups'] ?? []);

        return $this
            // Under its own name: a Mailable's public properties are merged into
            // the view data last, so `digest` would hand the view the raw rows.
            ->markdown('mail.admin.sales-digest', ['safe' => $this->escaped($this->digest)])
            ->subject(sprintf('[%s] לידים להיום: %d חמים, %d הרשמות', config('app.name'), SalesDigest::hotCount($this->digest), $signups));
    }
}
