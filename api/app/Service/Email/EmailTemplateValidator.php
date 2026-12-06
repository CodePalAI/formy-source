<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use Keepsuit\Liquid\Environment;
use Keepsuit\Liquid\EnvironmentFactory;
use Keepsuit\Liquid\Exceptions\LiquidException;
use Keepsuit\Liquid\Nodes\Variable;
use Keepsuit\Liquid\Parse\ParseTreeVisitor;

/**
 * The gate between "saved" and "sendable".
 *
 * A template can be saved in any state — half-written drafts are the normal
 * case while someone is working. Activation is where it has to be correct,
 * because after that the next matching trigger sends it to real people with no
 * further human review.
 *
 * The class of bug this exists to catch is the one everyone has received: the
 * email that arrives saying "Hi {{ user.first_name }}". That happens when a
 * template references a variable its trigger does not provide, which is
 * knowable at edit time and so should never reach an inbox.
 */
class EmailTemplateValidator
{
    /**
     * Long enough to be truncated in every major client, at which point the
     * author is writing text nobody will read.
     */
    public const SUBJECT_MAX = 120;

    public const PREHEADER_MAX = 140;

    private ?Environment $syntaxEnvironment = null;

    public function __construct(private readonly LiquidRenderer $liquid)
    {
    }

    /**
     * @return array<string, array<int, string>> Errors keyed by locale, plus a
     *                                           `_` key for template-wide problems. Empty means sendable.
     */
    public function validate(EmailTemplate $template): array
    {
        $errors = [];

        $general = $this->validateTemplate($template);

        if ($general !== []) {
            $errors['_'] = $general;
        }

        $locales = $template->locales();

        if ($locales === []) {
            $errors['_'][] = 'לתבנית אין תוכן באף שפה.';

            return $errors;
        }

        foreach ($locales as $locale) {
            $localeErrors = $this->validateLocale($template, $locale);

            if ($localeErrors !== []) {
                $errors[$locale] = $localeErrors;
            }
        }

        return $errors;
    }

    public function passes(EmailTemplate $template): bool
    {
        return $this->validate($template) === [];
    }

    public function validateContext(EmailTemplate $template, array $data): array
    {
        $content = $template->contentFor();
        $strings = array_merge([
            (string) ($content['subject'] ?? ''),
            (string) ($content['preheader'] ?? ''),
        ], $this->collectText($template, $content));
        $errors = [];
        foreach ($strings as $string) {
            $errors = array_merge($errors, $this->liquid->validate($string, $data));
        }

        return array_values(array_unique($errors));
    }

    private function validateTemplate(EmailTemplate $template): array
    {
        $errors = [];

        if (! in_array($template->category, EmailMessage::CATEGORIES, true)) {
            $errors[] = sprintf('הקטגוריה "%s" אינה מוכרת.', $template->category);
        }

        if ($template->trigger_key !== null && ! EmailTriggerRegistry::exists($template->trigger_key)) {
            $errors[] = sprintf('הטריגר "%s" אינו קיים.', $template->trigger_key);
        }

        if (! in_array($template->body_format, EmailTemplate::FORMATS, true)) {
            $errors[] = sprintf('פורמט התוכן "%s" אינו נתמך.', $template->body_format);
        }

        if (! empty($template->from_email) && ! app(SenderDomainPolicy::class)->allows($template->from_email)) {
            $domains = app(SenderDomainPolicy::class)->domains();
            $errors[] = $domains === []
                ? 'לא הוגדר דומיין שולח מורשה: הגדירו FORMY_EMAIL_ALLOWED_SENDER_DOMAINS או MAIL_FROM_ADDRESS.'
                : sprintf('כתובת השולח "%s" אינה בדומיין ש-Formy רשאית לשלוח ממנו (%s).', $template->from_email, implode(', ', $domains));
        }

        if (! in_array($template->default_locale, $template->locales(), true)) {
            $errors[] = sprintf('אין תוכן בשפת ברירת המחדל (%s).', $template->default_locale);
        }

        return $errors;
    }

    private function validateLocale(EmailTemplate $template, string $locale): array
    {
        $content = $template->contentFor($locale);
        $errors = [];

        $subject = trim((string) ($content['subject'] ?? ''));

        if ($subject === '') {
            $errors[] = 'חסרה שורת נושא.';
        } elseif (mb_strlen($subject) > self::SUBJECT_MAX) {
            $errors[] = sprintf('שורת הנושא ארוכה מ-%d תווים.', self::SUBJECT_MAX);
        }

        $preheader = trim((string) ($content['preheader'] ?? ''));

        if (mb_strlen($preheader) > self::PREHEADER_MAX) {
            $errors[] = sprintf('טקסט התצוגה המקדימה ארוך מ-%d תווים.', self::PREHEADER_MAX);
        }

        $body = $this->collectText($template, $content);

        if (trim(implode('', $body)) === '') {
            $errors[] = 'גוף ההודעה ריק.';
        }

        $errors = array_merge($errors, $this->validateVariables($template, array_merge([$subject, $preheader], $body)));
        $errors = array_merge($errors, $this->validateLinks($template, $content));

        return array_values(array_unique($errors));
    }

    /**
     * Every author-supplied string in the template, so variable checking sees
     * the button URLs and image alt text too — a broken `{{ }}` in an href is
     * more damaging than one in a paragraph, because it produces a link that
     * silently goes nowhere.
     */
    private function collectText(EmailTemplate $template, array $content): array
    {
        if ($template->body_format === EmailTemplate::FORMAT_HTML) {
            return [(string) ($content['html'] ?? '')];
        }

        $text = [];

        foreach ($content['blocks'] ?? [] as $block) {
            if (! is_array($block)) {
                continue;
            }

            foreach (['text', 'html', 'url', 'src', 'href', 'alt'] as $field) {
                if (isset($block[$field]) && is_string($block[$field])) {
                    $text[] = $block[$field];
                }
            }

            foreach ($block['items'] ?? [] as $item) {
                if (is_string($item)) {
                    $text[] = $item;
                }
            }
        }

        return $text;
    }

    /**
     * The core check: does every referenced variable actually exist for this
     * trigger?
     *
     * Reported per unknown path rather than as one "template is invalid", so
     * the author is told which word to fix.
     */
    private function validateVariables(EmailTemplate $template, array $strings): array
    {
        $available = array_keys(EmailTriggerRegistry::variablesFor($template->trigger_key));
        $roots = EmailTriggerRegistry::rootsFor($template->trigger_key);
        $sample = EmailTriggerRegistry::sampleDataFor($template->trigger_key);
        $errors = [];

        foreach ($strings as $string) {
            $errors = array_merge($errors, $this->validateLiquid($string, $sample));

            foreach ($this->liquid->referencedVariables($string) as $path) {
                if (in_array($path, $available, true)) {
                    continue;
                }

                // A known root with an unknown leaf is a typo; an unknown root
                // usually means the template is bound to the wrong trigger.
                $root = strtok($path, '.');

                $errors[] = in_array($root, $roots, true)
                    ? sprintf('המשתנה {{ %s }} אינו קיים.', $path)
                    : sprintf('המשתנה {{ %s }} אינו זמין בטריגר הזה.', $path);
            }
        }

        return $errors;
    }

    private function validateLiquid(string $source, array $sample): array
    {
        if (! str_contains($source, '{{') && ! str_contains($source, '{%')) {
            return [];
        }

        $environment = $this->syntaxEnvironment ??= EnvironmentFactory::new()->build();

        try {
            $parsed = $environment->parseString($source);
        } catch (LiquidException) {
            return [__('Invalid Liquid syntax. Check template tags and expressions.')];
        }

        $errors = [];

        // Strict rendering only visits the branch selected by sample data.
        // Check parsed filters in every branch, without interpreting raw text.
        ParseTreeVisitor::for($parsed)
            ->addCallbackFor(Variable::class, function (Variable $variable, mixed $context) use ($environment, &$errors) {
                foreach ($variable->filters as [$name]) {
                    if (! $environment->filterRegistry->has($name)) {
                        $errors[] = __('Unsupported Liquid filter ":filter".', ['filter' => $name]);
                    }
                }

                return [null, $context];
            })
            ->visit();

        if ($errors === [] && $this->liquid->validate($source, $sample) !== []) {
            $errors[] = __('A Liquid expression could not be rendered with the template variables.');
        }

        return $errors;
    }

    /**
     * Deliverability rules that are not opinions.
     *
     * The unsubscribe requirement is the important one: sending marketing or
     * lifecycle mail without a visible way out is what gets a sending domain
     * blocked, and under Israeli law (חוק התקשורת, תיקון 40) it is also not
     * optional. Transactional mail is exempt and must stay exempt — an
     * unsubscribe link on a password reset invites people to opt out of their
     * own account recovery.
     */
    private function validateLinks(EmailTemplate $template, array $content): array
    {
        $errors = [];
        $haystack = implode(' ', $this->collectText($template, $content));

        $needsUnsubscribe = in_array($template->category, [
            EmailMessage::CATEGORY_MARKETING,
            EmailMessage::CATEGORY_LIFECYCLE,
        ], true);

        if ($needsUnsubscribe
            && ! str_contains($haystack, 'unsubscribe_url')
            && ! str_contains($haystack, 'preferences_url')) {
            $errors[] = 'דיוור שיווקי או מחזור-חיים חייב לכלול קישור הסרה ({{ unsubscribe_url }}).';
        }

        if (preg_match('#(?<!\w)http://(?!localhost)#', $haystack) === 1) {
            $errors[] = 'יש קישור לא מאובטח (http://). השתמשו ב-https.';
        }

        return $errors;
    }
}
