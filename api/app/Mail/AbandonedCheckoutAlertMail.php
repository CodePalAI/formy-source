<?php

namespace App\Mail;

use Carbon\CarbonInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Str;

/**
 * Somebody opened checkout, or failed to pay, about an hour ago and has not
 * bought.
 *
 * Goes to Formy's own sales mailbox, never to the customer. The button only
 * opens a draft in the founder's own mail client; nothing is sent unless he
 * sends it himself.
 */
class AbandonedCheckoutAlertMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public const BUTTON_LABEL = 'כתיבת מייל ללקוח';

    public const NOTE_SUBJECT = 'אפשר לעזור עם ההרשמה ל-Formy?';

    private const STAGE_LABELS = [
        'checkout.opened' => 'דף התשלום נפתח',
        'checkout.closed' => 'דף התשלום נסגר',
        'checkout.failed' => 'התשלום נכשל',
    ];

    private const FAILURE_LABELS = [
        'payment_failed' => 'התשלום לא עבר',
        'load_failed' => 'רכיב התשלום של Paddle לא נטען, אולי בגלל חוסם פרסומות או הרשת',
        'timeout' => 'דף התשלום לא נטען תוך 20 שניות',
        'provider_error' => 'Paddle החזיר שגיאה',
        'bootstrap_failed' => 'השרת לא הצליח להכין את התשלום',
    ];

    private const SURFACE_LABELS = [
        'pricing_page' => 'דף המחירים',
        'home_pricing' => 'המחירון בדף הבית',
        'upgrade_modal' => 'חלון השדרוג',
        'plan_limit' => 'חסימה של המסלול',
        'billing_settings' => 'הגדרות החיוב',
        'email' => 'קישור במייל',
        'checkout_recovery' => 'קישור השחזור של Paddle',
    ];

    private const GATE_LABELS = [
        'signer_blocked_email' => 'חתימה שנחסמה',
        'quota_warning_email' => 'אזהרת מכסה',
        'trial_email' => 'תקופת הניסיון',
        'trial_midpoint_email' => 'אמצע תקופת הניסיון',
        'trial_last_day_email' => 'היום האחרון בניסיון',
        'uploads_unavailable_email' => 'קבצים שלא התקבלו',
        'storage_blocked_email' => 'אחסון מלא שחסם משיב',
        'storage_warning_email' => 'אזהרת אחסון',
        'storage_exhausted_email' => 'אחסון מלא',
        'paddle_recovery_email' => 'מייל השחזור של Paddle',
    ];

    public function __construct(public array $alert)
    {
    }

    /**
     * The note the button drafts, addressed to nobody by name: account names
     * are as often an organisation ("התנועה לחופש בחירה בלידה") as a person,
     * and a first word picked out of one reads as a mail merge. Help only,
     * with no link, price or offer.
     *
     * @return array{subject: string, body: string}
     */
    public static function note(array $alert): array
    {
        $attempt = self::headlineAttempt($alert);
        $plan = self::planName($attempt['plan_family'] ?? null);
        $target = $plan ? "למסלול {$plan} ב-Formy" : 'ל-Formy';
        $stage = $attempt['failure']['stage'] ?? null;

        $lines = match (true) {
            ($attempt['failure'] ?? null) !== null && $stage === 'payment' => [
                "ראיתי שניסית להירשם {$target} ושהתשלום לא עבר.",
                'אם משהו נתקע, אשמח לעזור לסדר את זה. אפשר פשוט להשיב למייל הזה.',
            ],
            ($attempt['failure'] ?? null) !== null => [
                "ראיתי שניסית להירשם {$target} ושדף התשלום לא נטען כמו שצריך.",
                'אם משהו נתקע, אשמח לעזור לסדר את זה. אפשר פשוט להשיב למייל הזה.',
            ],
            default => [
                "ראיתי שהתחלת להירשם {$target} ולא סיימת, ורציתי לשאול אם משהו נתקע בדרך או לא היה ברור.",
                'אם יש שאלה, אשמח לעזור. אפשר פשוט להשיב למייל הזה.',
            ],
        };

        return [
            'subject' => self::NOTE_SUBJECT,
            'body' => implode("\n\n", ['היי,', ...$lines]),
        ];
    }

    /**
     * A `mailto:` that opens the note in the founder's own mail client
     * (RFC 6068: everything but the `@` percent-encoded, CRLF line breaks).
     */
    public static function mailto(?string $email, array $note): ?string
    {
        $email = trim((string) $email);
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            return null;
        }

        return 'mailto:'.str_replace('%40', '@', rawurlencode($email))
            .'?subject='.rawurlencode($note['subject'])
            .'&body='.rawurlencode(str_replace("\n", "\r\n", $note['body']));
    }

    /**
     * The attempt the alert leads with: the latest one whose payment form
     * opened, otherwise the latest one.
     */
    public static function headlineAttempt(array $alert): array
    {
        $attempts = $alert['attempts'] ?? [];
        $opened = array_values(array_filter($attempts, fn (array $attempt) => ($attempt['opened_at'] ?? null) !== null));

        return end($opened) ?: (end($attempts) ?: []);
    }

    public function build()
    {
        return $this
            // Under its own name: a Mailable's public properties are merged into
            // the view data last, so `alert` would hand the view the raw values.
            ->markdown('mail.admin.abandoned-checkout-alert', ['safe' => $this->presented()])
            ->subject($this->subjectLine());
    }

    private function subjectLine(): string
    {
        $attempt = self::headlineAttempt($this->alert);
        $parts = array_filter([
            Str::limit(self::plainText($this->alert['user']['name'] ?? ''), 80),
            self::plainText($this->alert['user']['email'] ?? ''),
            self::planLabel($attempt),
        ], fn ($part) => $part !== null && $part !== '');

        return sprintf(
            '[%s] %s: %s',
            config('app.name'),
            ($attempt['failure'] ?? null) !== null ? 'ניסיון תשלום שנכשל' : 'תשלום שלא הושלם',
            implode(' · ', $parts),
        );
    }

    /**
     * Everything the view prints, with what the account typed escaped for
     * Markdown so a name cannot become a working link next to the real ones.
     */
    private function presented(): array
    {
        $alert = $this->alert;
        $headline = self::headlineAttempt($alert);
        $note = self::note($alert);
        $user = $alert['user'];

        return [
            'id' => $user['id'],
            'name' => SalesDigestMail::md($user['name'] ?? ''),
            'email' => SalesDigestMail::md($user['email'] ?? ''),
            'failed' => ($headline['failure'] ?? null) !== null,
            'summary' => $this->summary($headline),
            'last_activity' => $this->moment($alert['last_activity_at'] ?? null),
            'attempt_count' => (int) ($alert['attempt_count'] ?? count($alert['attempts'] ?? [])),
            'attempts' => array_map(fn (array $attempt) => $this->attemptLine($attempt), $alert['attempts'] ?? []),
            'account' => $this->accountLines($alert),
            'mailto' => self::mailto($user['email'] ?? null, $note),
            'button_label' => self::BUTTON_LABEL,
            'note_subject' => $note['subject'],
            'note_lines' => explode("\n", $note['body']),
        ];
    }

    private function attemptLine(array $attempt): string
    {
        $transaction = isset($attempt['transaction_id']) ? SalesDigestMail::md((string) $attempt['transaction_id']) : null;
        if ($transaction !== null && ! empty($attempt['paddle_url'])) {
            $transaction = "[{$transaction}]({$attempt['paddle_url']})";
        }
        $origin = $this->originLabel($attempt);

        $failure = $attempt['failure'] ?? null;
        $reason = $failure['reason'] ?? null;
        $stage = $failure !== null
            ? 'נכשל: '.self::failureLabel($failure).(isset(self::FAILURE_LABELS[$reason]) ? " (`{$reason}`)" : '')
            : (self::STAGE_LABELS[$attempt['furthest'] ?? ''] ?? null);

        return implode(' · ', array_filter([
            '**'.(self::planLabel($attempt) ?? 'מסלול לא ידוע').'**',
            $this->moment($attempt['started_at'] ?? null),
            $stage,
            $origin ? "דרך: {$origin}" : null,
            $transaction ? "עסקה: {$transaction}" : null,
        ]));
    }

    /** @return list<string> */
    private function accountLines(array $alert): array
    {
        $signedUp = ($alert['signed_up_at'] ?? null) instanceof CarbonInterface
            ? $this->date($alert['signed_up_at']).' ('.$alert['signed_up_at']->copy()->locale('he')->diffForHumans().')'
            : 'לא ידוע';
        $forms = $alert['forms'] ?? [];
        $titles = array_map(fn ($title) => SalesDigestMail::md((string) $title), $forms['titles'] ?? []);
        $formsLine = implode(' · ', array_filter([
            (string) (int) ($forms['count'] ?? 0),
            ! empty($forms['published']) ? 'פורסמו: '.(int) $forms['published'] : null,
            ! empty($forms['signature']) ? 'עם שדה חתימה' : null,
            $titles !== [] ? implode(' | ', $titles) : null,
        ], fn ($part) => $part !== null));
        $signed = (int) ($alert['responses']['signed'] ?? 0);
        $responsesLine = (int) ($alert['responses']['total'] ?? 0).($signed > 0 ? " · חתומות: {$signed}" : '');
        $links = '[פרטים באדמין]('.$alert['user']['lookup_url'].')'
            .(! empty($alert['paddle_customer_url']) ? ' · [הלקוח ב-Paddle]('.$alert['paddle_customer_url'].')' : '');

        return array_values(array_filter([
            "**הצטרפות:** {$signedUp}",
            ! empty($alert['source']) ? '**מקור:** '.SalesDigestMail::md((string) $alert['source']) : null,
            '**מסלול נוכחי:** '.$this->tierLabel($alert),
            "**טפסים:** {$formsLine}",
            "**תשובות:** {$responsesLine}",
            $links,
        ]));
    }

    private function summary(array $attempt): string
    {
        $plan = self::planLabel($attempt);

        if (($attempt['failure'] ?? null) !== null) {
            $what = $plan ? "ניסיון התשלום על **{$plan}**" : 'ניסיון התשלום';
            $when = $this->moment($attempt['failed_at'] ?? $attempt['started_at'] ?? null);

            return "{$what} נכשל ב-{$when}: ".self::failureLabel($attempt['failure']).'.';
        }

        $what = $plan ? "התשלום על **{$plan}**" : 'התשלום';
        $when = $this->moment($attempt['opened_at'] ?? $attempt['started_at'] ?? null);

        return "{$what} נפתח ב-{$when} ולא הושלם.";
    }

    private static function failureLabel(array $failure): string
    {
        return self::FAILURE_LABELS[$failure['reason'] ?? ''] ?? 'סיבה לא ידועה';
    }

    private function originLabel(array $attempt): ?string
    {
        $surface = self::SURFACE_LABELS[$attempt['source_surface'] ?? ''] ?? null;
        $gate = self::GATE_LABELS[$attempt['gate'] ?? ''] ?? null;

        return $surface && $gate ? "{$surface} ({$gate})" : ($surface ?? $gate);
    }

    private function tierLabel(array $alert): string
    {
        $tier = self::planName($alert['tier'] ?? null) ?? 'Free';
        $trial = $alert['trial'] ?? null;

        if (is_array($trial) && ($trial['ends_at'] ?? null) instanceof CarbonInterface) {
            return sprintf('%s · ניסיון %s עד %s', $tier, self::planName($trial['tier'] ?? null) ?? '', $this->date($trial['ends_at']));
        }

        return $tier;
    }

    private static function planLabel(array $attempt): ?string
    {
        $plan = self::planName($attempt['plan_family'] ?? null);
        if ($plan === null) {
            return null;
        }
        $interval = ['monthly' => 'חיוב חודשי', 'yearly' => 'חיוב שנתי'][$attempt['billing_interval'] ?? ''] ?? null;

        return $interval ? "{$plan}, {$interval}" : $plan;
    }

    /** As Paddle's checkout and the pricing page name the plans. */
    private static function planName(?string $family): ?string
    {
        return is_string($family) && $family !== '' ? ucfirst($family) : null;
    }

    private function moment(mixed $time): string
    {
        if (! $time instanceof CarbonInterface) {
            return '';
        }

        return $time->copy()->setTimezone($this->timezone())->format('d.m.Y H:i');
    }

    private function date(CarbonInterface $time): string
    {
        return $time->copy()->setTimezone($this->timezone())->format('d.m.Y');
    }

    private function timezone(): string
    {
        return (string) config('email.send_window.timezone', 'Asia/Jerusalem');
    }

    /** One line of plain text for a header: no control or direction characters. */
    private static function plainText(string $value): string
    {
        return trim((string) preg_replace('/[\p{C}\s]+/u', ' ', $value));
    }
}
