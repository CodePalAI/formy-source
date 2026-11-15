<?php

namespace App\Mail;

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

    private function escaped(array $digest): array
    {
        foreach (['signer_blocked', 'checkout_interest', 'near_quota', 'trials_started', 'trials_ending', 'signups', 'discount_requests'] as $section) {
            $digest[$section] = array_map(function (array $row) {
                foreach (['name', 'email', 'source', 'plan', 'organization'] as $key) {
                    if (isset($row[$key]) && is_string($row[$key])) {
                        $row[$key] = self::md($row[$key]);
                    }
                }
                if (isset($row['forms']) && is_array($row['forms'])) {
                    $row['forms'] = array_map(fn ($title) => self::md((string) $title), $row['forms']);
                }

                return $row;
            }, $digest[$section] ?? []);
        }

        return $digest;
    }

    public function build()
    {
        $leads = count($this->digest['signer_blocked'] ?? [])
            + count($this->digest['checkout_interest'] ?? [])
            + count($this->digest['trials_ending'] ?? [])
            + count($this->digest['discount_requests'] ?? []);

        return $this
            // Under its own name: a Mailable's public properties are merged into
            // the view data last, so `digest` would hand the view the raw rows.
            ->markdown('mail.admin.sales-digest', ['safe' => $this->escaped($this->digest)])
            ->subject(sprintf('[%s] לידים להיום: %d חמים, %d הרשמות', config('app.name'), $leads, count($this->digest['signups'] ?? [])));
    }
}
