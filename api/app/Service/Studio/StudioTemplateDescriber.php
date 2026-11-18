<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Service\AI\Prompts\Studio\DescribeQuickTemplatePrompt;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * "Describe in words": a person's few words about their template as the
 * quick builder's fields. The model answers every field (null to leave it),
 * each a value of the builder's own lists; code keeps what differs from the
 * builder's fields as they are, only text the person's words hold (never a
 * phone number or name of the model's own), and never a logo, a picture or
 * a file. What changed is said by code, in Hebrew.
 */
class StudioTemplateDescriber
{
    /** The fields the model may set, in the order the summary names them. */
    public const FIELDS = [
        'org_name_he', 'lines', 'footer_he', 'declaration_he', 'form_code_prefix',
        'header_layout', 'logo_size', 'accent', 'font', 'numbering', 'page_size',
        'receipt_stamp', 'scan_box', 'section_boxes', 'page_numbers', 'form_number', 'applicant_signature', 'gender_note',
    ];

    private const SWITCHES = ['receipt_stamp', 'scan_box', 'section_boxes', 'page_numbers', 'form_number', 'applicant_signature', 'gender_note'];

    /** A field the model left as it is (null is a value: no accent). */
    private const KEEP = "\0keep";

    public function __construct(private StudioCompleterFactory $completers)
    {
    }

    /**
     * Whether "describe in words" is offered: switched on (`studio:describe
     * --on`, off until then) and a model to ask configured.
     */
    public static function available(): bool
    {
        return self::switchedOn() && self::modelConfigured();
    }

    public static function switchedOn(): bool
    {
        try {
            return (Setting::get(SettingsKey::STUDIO_DESCRIBE)['on'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    public static function modelConfigured(): bool
    {
        return is_string(config('services.openai.api_key')) && trim((string) config('services.openai.api_key')) !== '';
    }

    /** Whether `$text` holds anything to read, and so is a call to the model. */
    public static function needsModel(string $text): bool
    {
        return preg_match('/[\p{L}\d]{2}/u', trim((string) preg_replace('/\s+/u', ' ', $text))) === 1;
    }

    /** Switches it on or off, saying who and when. */
    public static function switchTo(bool $on, ?string $by = null): void
    {
        Setting::set(SettingsKey::STUDIO_DESCRIBE, ['on' => $on, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /** @return array{on: bool, by: ?string, at: ?string} */
    public static function switchState(): array
    {
        $state = (array) (Setting::get(SettingsKey::STUDIO_DESCRIBE) ?? []);

        return ['on' => ($state['on'] ?? false) === true, 'by' => $state['by'] ?? null, 'at' => $state['at'] ?? null];
    }

    /**
     * @param  array<string, mixed>  $current  the builder's fields as they are now
     * @return array{fields: array<string, mixed>, changed: list<string>, preset: ?string, notes_he: list<string>, summary_he: string}
     */
    public function describe(string $text, array $current): array
    {
        $text = trim((string) preg_replace('/\s+/u', ' ', $text));
        // Nothing to read: no call.
        if (! self::needsModel($text)) {
            return self::nothing();
        }

        $current = self::current($current);
        $started = microtime(true);
        // Anything on the way to the model (no key here, the service away) is the same answer to the person.
        try {
            $prompt = new DescribeQuickTemplatePrompt(Str::limit($text, 1000, ''), $current);
            $prompt->setGptCompleter($completer = $this->completers->make($prompt->model()));
            $completer->capRequestTimeout((int) config('studio.describe.timeout_seconds', 30));
            $answer = (array) $prompt->execute();
        } catch (Throwable $exception) {
            Log::warning('Studio template describe failed', ['error' => $exception::class, 'message' => Str::limit($exception->getMessage(), 300)]);

            throw new HttpException(503, trans('studio.chat.unavailable'));
        }
        Log::info('Studio template described', ['model' => $prompt->model(), 'ms' => (int) round((microtime(true) - $started) * 1000)]);

        $fields = [];
        foreach (self::FIELDS as $key) {
            $value = self::value($key, $answer[$key] ?? null, $text);
            if ($value !== self::KEEP && ! self::same($key, $value, $current[$key] ?? null)) {
                $fields[$key] = $value;
            }
        }

        // A font the builder does not have is said so, and never swapped for one the person did not name.
        $font = self::fontElsewhere($text);
        if ($font !== null && preg_match('/arial|אריאל|times|טיימס|טיימז/iu', $text) !== 1) {
            unset($fields['font']);
        }

        // A wish about the whole look: the builder's own style card, applied before the fields.
        $preset = is_string($answer['preset'] ?? null) && in_array($answer['preset'], (array) config('studio.templates.quick.presets'), true) ? $answer['preset'] : null;
        $notes = self::notes($text, $font);

        if ($fields === [] && $preset === null) {
            return self::nothing($notes);
        }

        return [
            'fields' => $fields,
            'changed' => array_keys($fields),
            'preset' => $preset,
            'notes_he' => $notes,
            'summary_he' => self::withNotes(self::summary($fields, $preset), $notes),
        ];
    }

    /**
     * The builder's fields as they are now, each in the shape it takes: text
     * as text, the lines as a list of text, a switch on or off; anything
     * else left out, so nothing a client sends can break the comparison.
     *
     * @param  array<string, mixed>  $current
     * @return array<string, mixed>
     */
    private static function current(array $current): array
    {
        $clean = [];
        foreach (self::FIELDS as $key) {
            if (! array_key_exists($key, $current)) {
                continue;
            }
            $value = $current[$key];
            $clean[$key] = match (true) {
                $key === 'lines' => array_values(array_filter(
                    array_map(static fn ($line) => is_scalar($line) ? trim((string) $line) : '', is_array($value) ? $value : []),
                    static fn (string $line) => $line !== '',
                )),
                in_array($key, self::SWITCHES, true) => is_bool($value) ? $value : null,
                default => is_scalar($value) ? Str::limit(trim((string) $value), 2000, '') : null,
            };
        }

        return $clean;
    }

    /** "עדכנו: 3 שורות. כתובת האתר לא נכתבה בתיאור, ולכן לא הוספנו אותה." */
    private static function withNotes(string $line, array $notes): string
    {
        return $notes === [] ? $line : $line . '. ' . implode(' ', $notes);
    }

    /**
     * A font the person named that the builder does not have, as they wrote
     * it ("דוד", "Calibri"); null when they named none, or one it has.
     */
    private static function fontElsewhere(string $text): ?string
    {
        if (preg_match('/(?:ה?גופן|ה?פונט|font)\s*[:\-–]?\s*["\'״׳]?([\p{L}]+)/iu', $text, $named) === 1
            && in_array(mb_strtolower($named[1]), self::FONTS_ELSEWHERE, true)) {
            return $named[1];
        }
        // A name that is only ever a font's ("Calibri", not "David" or "Georgia") is one whatever comes before it.
        if (preg_match('/(?<![\p{L}])(tahoma|calibri|helvetica|verdana|heebo|garamond|cambria|narkisim)(?![\p{L}])/iu', $text, $latin) === 1) {
            return $latin[1];
        }

        return null;
    }

    /**
     * What the person asked for that could not be done, in a sentence each: a
     * font the builder does not have, and a web address, phone number or
     * email they asked for without writing it (whatever the model made of
     * it: text their words do not hold is never kept). What follows "בלי"
     * up to the next comma is not asked for, so when in doubt nothing is said.
     *
     * @return list<string>
     */
    private static function notes(string $text, ?string $font): array
    {
        $notes = $font === null ? [] : [trans('studio.template.describe.notes.font', ['font' => $font], 'he')];
        $asked = (string) preg_replace('/(?<![\p{L}])(?:ו?בלי|ו?ללא|without|no)\s[^,.;]*/iu', '', $text);
        $missing = [
            'site' => preg_match(self::ASKS_SITE, $asked) === 1 && preg_match(self::WEB_ADDRESS, $text) !== 1,
            'phone' => preg_match(self::ASKS_PHONE, $asked) === 1 && preg_match(self::PHONE_NUMBER, $text) !== 1,
            'email' => preg_match(self::ASKS_EMAIL, $asked) === 1 && ! str_contains($text, '@'),
        ];
        foreach (['site', 'phone', 'email'] as $kind) {
            if ($missing[$kind]) {
                $notes[] = trans('studio.template.describe.notes.' . $kind, [], 'he');
            }
        }

        return $notes;
    }

    /** Fonts people name that the builder does not have (it has Arial and Times New Roman). */
    private const FONTS_ELSEWHERE = [
        'דוד', 'david', 'מרים', 'miriam', 'פרנק', 'frank', 'נרקיסים', 'narkisim', 'גישה', 'gisha', 'גוטמן', 'guttman',
        'טאהומה', 'תהומה', 'tahoma', 'קליברי', 'calibri', 'הלבטיקה', 'helvetica', 'ורדנה', 'verdana', 'רוביק', 'rubik',
        'היבו', 'heebo', 'אסיסטנט', 'assistant', 'אלף', 'alef', 'סגואי', 'segoe', 'cambria', 'georgia', 'garamond', 'courier',
    ];

    /** A web address (never an email's domain), a phone number. */
    private const WEB_ADDRESS = '/(?:https?:\/\/|www\.|(?<![@\p{L}\d.\-])[a-z0-9\-]+\.(?:co\.il|org\.il|gov\.il|ac\.il|net\.il|muni\.il|com|org|net|il|io|info)(?![a-z]))/iu';

    private const PHONE_NUMBER = '/(?:\d[\s\-–]?){7,}/u';

    /** Asking for a web address, a phone number, an email, by name ("ואתר", "ומספר הטלפון", "המייל"). */
    private const ASKS_SITE = '/(?<![\p{L}])(?:ו?[הבל]?אתר|website|web\s*site)(?![\p{L}])/iu';

    private const ASKS_PHONE = '/(?<![\p{L}])(?:ו?[הבל]?(?:טלפון|טל[\'׳]|פקס|נייד)|phone|tel|fax)(?![\p{L}])/iu';

    private const ASKS_EMAIL = '/(?<![\p{L}])(?:ו?[הבל]?(?:מייל|דוא["״]?ל|דואר\s+אלקטרוני)|e-?mail)(?![\p{L}])/iu';

    /** The label of a contact line, as people write it before the number or address. */
    private const CONTACT_LABEL = '(?:טלפון|טל[\'׳]?|פקס|נייד|מייל|דוא["״]?ל|דואר\s+אלקטרוני|כתובת\s+ה?אתר|אתר|phone|tel|fax|e-?mail|website|web)';

    /** Words of a contact label: neither the person's nor the model's, so neither counted for nor against a line. */
    private const LABEL_WORDS = ['טלפון', 'טל', 'פקס', 'נייד', 'מייל', 'דואל', 'דואר', 'אלקטרוני', 'כתובת', 'אתר', 'האתר', 'phone', 'tel', 'fax', 'email', 'e-mail', 'mail', 'web', 'website', 'site'];

    /** The builder shows three lines under the name. */
    private const BUILDER_LINES = 3;

    /**
     * @param  list<string>  $notes
     * @return array{fields: array<string, mixed>, changed: list<string>, preset: null, notes_he: list<string>, summary_he: string}
     */
    private static function nothing(array $notes = []): array
    {
        return [
            'fields' => [],
            'changed' => [],
            'preset' => null,
            'notes_he' => $notes,
            'summary_he' => self::withNotes(trans('studio.template.describe.nothing', [], 'he'), $notes),
        ];
    }

    /**
     * A field the model set, as the builder takes it; KEEP when it set none,
     * or a value outside the builder's lists or the person's words.
     */
    private static function value(string $key, mixed $value, string $text): mixed
    {
        $quick = (array) config('studio.templates.quick');
        $lists = [
            'header_layout' => $quick['header_layouts'] ?? [],
            'logo_size' => $quick['logo_sizes'] ?? [],
            'font' => $quick['fonts'] ?? [],
            'numbering' => $quick['numbering'] ?? [],
            'page_size' => ['A4', 'Letter'],
        ];
        $limits = ['org_name_he' => 200, 'footer_he' => 200, 'declaration_he' => 2000, 'form_code_prefix' => (int) ($quick['form_code_prefix_max'] ?? 12)];

        return match (true) {
            in_array($key, self::SWITCHES, true) => is_bool($value) ? $value : self::KEEP,
            isset($lists[$key]) => is_string($value) && in_array($value, (array) $lists[$key], true) ? $value : self::KEEP,
            // "none" is black: the builder's no accent.
            $key === 'accent' => match (true) {
                $value === 'none' => null,
                is_string($value) && in_array(strtolower($value), (array) ($quick['accents'] ?? []), true) => strtolower($value),
                default => self::KEEP,
            },
            $key === 'lines' => self::lines($value, $text) ?? self::KEEP,
            isset($limits[$key]) => is_string($value) && ($line = self::line($value, $limits[$key])) !== '' && self::grounded($line, $text)
                && ($key === 'declaration_he' || ! self::aboutTheLook($line)) ? $line : self::KEEP,
            default => self::KEEP,
        };
    }

    /** @return list<string>|null */
    private static function lines(mixed $value, string $text): ?array
    {
        if (! is_array($value)) {
            return null;
        }
        $lines = [];
        foreach ($value as $line) {
            $line = is_string($line) ? self::withLabel(self::line($line, 120), $text) : '';
            if ($line !== '' && self::grounded($line, $text) && ! self::aboutTheLook($line)) {
                $lines[] = $line;
            }
        }
        $lines = array_slice($lines, 0, min(self::BUILDER_LINES, StudioTemplates::MAX_LINES));

        return $lines === [] ? null : $lines;
    }

    /**
     * A contact line with its label as the person wrote it: "03-1234567"
     * is "טלפון 03-1234567" when that is what they wrote, "info@x.org" is
     * "מייל info@x.org"; a line with no label in their words stays as it is.
     */
    private static function withLabel(string $line, string $text): string
    {
        if ($line === '' || preg_match('/^(?:[\d\s\-–+()]{7,}|\S+@\S+|(?:https?:\/\/|www\.)\S+)$/iu', $line) !== 1) {
            return $line;
        }
        if (preg_match('/(?<![\p{L}])ו?(' . self::CONTACT_LABEL . ')\s*[:\-–]?\s*' . preg_quote($line, '/') . '/iu', $text, $label) === 1) {
            return $label[1] . ' ' . $line;
        }

        return $line;
    }

    /**
     * Words about how the template looks ("בסגנון מודרני ובלי צבע", "גופן
     * טיימס"), never a name, a line or a footer to print: they are the
     * style's, set by its choices and cards. A line most of whose words are
     * such words is one of them.
     */
    private static function aboutTheLook(string $line): bool
    {
        $words = array_values(array_filter(
            preg_split('/[\s,.;:!?\-–—\/"\'״׳()]+/u', mb_strtolower($line)) ?: [],
            static fn (string $word) => $word !== '',
        ));
        if ($words === []) {
            return false;
        }
        $look = 0;
        foreach ($words as $word) {
            $bare = (string) preg_replace('/^(?:ו|ה|ב|ל|כ|מ|ש|וה|וב|ול|ומ|וכ|כש|שה|שב|של)(?=\p{Hebrew}{2})/u', '', $word);
            if (in_array($word, self::LOOK_WORDS, true) || in_array($bare, self::LOOK_WORDS, true)) {
                $look++;
            }
        }

        return $look >= max(1, (int) ceil(count($words) / 2));
    }

    /** Words about the look of a template, and the joiners between them. */
    private const LOOK_WORDS = [
        // the look
        'סגנון', 'עיצוב', 'מראה', 'צבע', 'צבעים', 'גופן', 'פונט', 'כותרת', 'פריסה', 'לוגו', 'מסגרת', 'מסגרות', 'מספור', 'עיגול', 'עיגולים',
        // the cards and the choices
        'מודרני', 'מודרנית', 'רשמי', 'רשמית', 'מינימלי', 'מינימלית', 'נקי', 'נקייה', 'פשוט', 'פשוטה', 'עדכני', 'עדכנית', 'קלאסי', 'קלאסית', 'צעיר',
        'כחול', 'כחולה', 'ירוק', 'ירוקה', 'אדום', 'אדומה', 'שחור', 'שחורה', 'אפור', 'אפורה', 'כהה', 'בהיר', 'בהירה', 'טורקיז', 'בורדו', 'ענבר', 'כתום',
        'טיימס', 'times', 'arial', 'אריאל', 'גדול', 'גדולה', 'קטן', 'קטנה', 'בינוני', 'באמצע', 'במרכז', 'רגיל', 'רגילה',
        // the joiners
        'בלי', 'עם', 'ו', 'אבל', 'יותר', 'פחות', 'קצת', 'הכול', 'הכל', 'את', 'זה', 'של', 'תעשה', 'תעשו', 'עשו',
    ];

    private static function line(string $value, int $limit): string
    {
        return Str::limit(trim((string) preg_replace('/\s+/u', ' ', StudioHebrew::straightQuotes($value))), $limit, '');
    }

    /**
     * Text the person's words hold: every number in it is theirs, and most of
     * its words (a letter prefix and quote marks aside) are there too.
     */
    private static function grounded(string $value, string $text): bool
    {
        if (StudioChat::grounded($value, $text) === null) {
            return false;
        }
        $plain = static fn (string $string) => mb_strtolower((string) preg_replace('/["\'״׳“”„«»()\[\]]/u', '', $string));
        $haystack = $plain($text);
        $words = array_values(array_filter(
            preg_split('/[\s,.;:!?\-–—\/]+/u', $plain($value)) ?: [],
            static fn (string $word) => mb_strlen($word) >= 2 && preg_match('/\p{L}/u', $word) === 1
                && ! in_array($word, self::LABEL_WORDS, true),
        ));
        if ($words === []) {
            // A label alone is nothing to print; with a number or an address, the number speaks.
            return preg_match('/\d|@/u', $value) === 1;
        }
        $found = count(array_filter($words, static fn (string $word) => str_contains($haystack, $word)
            || (mb_strlen($word) > 3 && preg_match('/^[והבלמשכ]/u', $word) === 1 && str_contains($haystack, mb_substr($word, 1)))));

        return $found / count($words) >= 0.75;
    }

    private static function same(string $key, mixed $value, mixed $current): bool
    {
        return match (true) {
            $key === 'lines' => array_values(array_map('strval', (array) $current)) === $value,
            $key === 'accent' => (is_string($current) && $current !== '' ? strtolower($current) : null) === $value,
            in_array($key, self::SWITCHES, true) => is_bool($current) && $current === $value,
            default => is_string($current) && trim($current) === $value,
        };
    }

    /**
     * "עדכנו: סגנון מודרני, גופן Times New Roman, בלי חותמת קבלה": in the
     * builder panel's own words, so the change can be found there; a text
     * field by its name, a choice and an on/off field by what it became.
     */
    private static function summary(array $fields, ?string $preset = null): string
    {
        $names = $preset === null ? [] : [trans('studio.template.describe.presets.' . $preset, [], 'he')];
        foreach ($fields as $key => $value) {
            $names[] = match (true) {
                $key === 'lines' => trans_choice('studio.template.describe.fields.lines', count($value), ['count' => count($value)], 'he'),
                in_array($key, self::SWITCHES, true) => trans('studio.template.describe.' . ($value ? 'on' : 'off') . '.' . $key, [], 'he'),
                in_array($key, ['header_layout', 'logo_size', 'font', 'numbering', 'page_size', 'accent'], true)
                    => trans('studio.template.describe.values.' . $key . '.' . ($value ?? 'none'), [], 'he'),
                default => trans('studio.template.describe.fields.' . $key, [], 'he'),
            };
        }

        return trans('studio.template.describe.updated', ['fields' => implode(', ', $names)], 'he');
    }
}
