<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use Illuminate\Mail\Markdown;

/**
 * Renders a stored template into the subject and HTML that get sent.
 *
 * Splits cleanly in two: `EmailBlockRenderer` decides what the content looks
 * like, and this decides what wraps it. Keeping them apart is what lets the
 * preview endpoint render blocks for a template that has never been saved.
 */
class EmailTemplateRenderer
{
    public function __construct(
        private readonly EmailBlockRenderer $blocks,
        private readonly LiquidRenderer $liquid,
        private readonly EmailSupport $support,
        private readonly EmailTemplateTransport $transport,
    ) {
    }

    /**
     * @return array{subject: string, html: string, preheader: string, locale: string}
     */
    public function render(EmailTemplate $template, array $data, ?string $locale = null): array
    {
        $locale = $this->resolveLocale($template, $locale);
        $content = $template->contentFor($locale);

        return [
            'locale' => $locale,
            'subject' => $this->labelSubject(
                $this->renderSubject((string) ($content['subject'] ?? ''), $data),
                $template->category,
                $template->advertising_label_enabled,
            ),
            'preheader' => trim($this->liquid->render((string) ($content['preheader'] ?? ''), $data)),
            'html' => $this->html($template, $content, $data, $locale),
        ];
    }

    /**
     * Render arbitrary blocks that may not belong to a saved template.
     *
     * The editor's live preview calls this on every keystroke-ish update, so
     * it must not require the template to exist or to be valid.
     */
    public function renderBlocks(
        array $blocks,
        array $data,
        string $locale = 'he',
        string $preheader = '',
        ?string $replyTo = null,
        ?string $category = null,
    ): string {
        $direction = $this->direction($locale);
        $body = $this->blocks->render($blocks, $data, $direction);

        return $this->wrap($body, trim($this->liquid->render($preheader, $data)), $locale, $replyTo, $category);
    }

    /**
     * Interpolate a whole-document template without wrapping it.
     *
     * The counterpart of {@see self::renderBlocks()} for the raw-HTML format,
     * exposed so the preview endpoint takes the same path a real send does.
     */
    public function renderRawHtml(string $html, array $data): string
    {
        // Escaped the same way the send path escapes it, so the preview shows
        // what will actually arrive rather than a more permissive render.
        return $this->liquid->render($html, EmailBlockRenderer::escapeData($data));
    }

    /**
     * Subjects are plain text by definition — an inbox list renders no markup —
     * so any tags an interpolated value smuggles in are stripped rather than
     * escaped, which would show `&lt;b&gt;` in the subject line.
     */
    public function renderSubject(string $template, array $data): string
    {
        $subject = $this->liquid->render($template, $data);

        return trim(preg_replace('/\s+/u', ' ', strip_tags($subject)));
    }

    /**
     * The categories the deployment labels, limited to the ones that can be
     * advertising at all.
     */
    public static function advertisingCategories(): array
    {
        return array_values(array_intersect(
            (array) config('email.advertising_label.categories', []),
            EmailMessage::ADVERTISING_CATEGORIES,
        ));
    }

    /**
     * Prefix the advertising label required of a דבר פרסומת.
     *
     * In the subject rather than the body: it is where an Israeli reader looks
     * for it, it survives every client including the ones that strip styles,
     * and it is visible in the inbox list before the message is even opened —
     * which is the point of requiring it.
     *
     * Idempotent, so re-rendering a template (the editor preview does this on
     * every change) cannot stack "פרסומת: פרסומת: …".
     *
     * A non-advertising email (transactional, lifecycle, operational) never
     * carries the label: one typed into its subject is removed as well.
     */
    public function labelSubject(string $subject, ?string $category, bool $enabled = true): string
    {
        $label = trim((string) config('email.advertising_label.text', ''));

        if (! in_array($category, EmailMessage::ADVERTISING_CATEGORIES, true)) {
            return self::stripLabel($subject, $label);
        }

        if (! $enabled || $label === '' || ! in_array($category, self::advertisingCategories(), true)) {
            return $subject;
        }

        if (str_starts_with($subject, $label)) {
            return $subject;
        }

        return $label.': '.$subject;
    }

    /**
     * Remove a leading label in the "פרסומת:" form (stacked or not), never a
     * subject that merely begins with the word.
     */
    public static function stripLabel(string $subject, string $label = ''): string
    {
        $labels = array_unique(array_filter([trim($label), 'פרסומת']));
        $pattern = '/^(?:\s*(?:'.implode('|', array_map(fn ($l) => preg_quote($l, '/'), $labels)).')\s*[:：|\-–—]\s*)+/u';
        $stripped = preg_replace($pattern, '', $subject);

        return $stripped === null || trim($stripped) === '' ? $subject : $stripped;
    }

    private function html(EmailTemplate $template, array $content, array $data, string $locale): string
    {
        $preheader = trim($this->liquid->render((string) ($content['preheader'] ?? ''), $data));

        if ($template->body_format === EmailTemplate::FORMAT_HTML) {
            // The whole-document escape hatch. Interpolated but not wrapped:
            // an author who supplies a complete document has opted out of the
            // product layout, and silently re-wrapping it would break it.
            //
            // Not purified for the same reason — HTMLPurifier would strip the
            // `<html>`/`<head>`/`<style>` that make it a document. The data is
            // escaped instead, so a form title containing markup lands as text
            // rather than as tags, which is the half of the block path's
            // protection that actually applies here.
            return $this->liquid->render(
                (string) ($content['html'] ?? ''),
                EmailBlockRenderer::escapeData($data),
            );
        }

        $blocks = is_array($content['blocks'] ?? null) ? $content['blocks'] : [];
        $body = $this->blocks->render($blocks, $data, $this->direction($locale));

        return $this->wrap($body, $preheader, $locale, $template->reply_to, $template->category);
    }

    /**
     * Run the body through the product's mail layout.
     *
     * Resolved from the container rather than called statically because
     * `render` is an instance method, and because the container's instance is
     * the one configured with the app's mail theme.
     *
     * The locale is set for the duration of the render and restored after: the
     * layout reads `app()->getLocale()` to decide `dir="rtl"`, and a preview of
     * the English copy must not leave a queue worker in English for whatever
     * job it picks up next.
     */
    private function wrap(string $body, string $preheader, string $locale, ?string $replyTo, ?string $category): string
    {
        $html = $this->preheaderHtml($preheader).$body;
        $replyAddress = $this->support->templateReplyTo($replyTo);
        $mailSupport = $category === EmailMessage::CATEGORY_OPERATIONAL ? null : $this->support->footer(
            $replyAddress === null ? [] : [$replyAddress],
            mailer: $this->transport->mailerName($category ?? EmailMessage::CATEGORY_TRANSACTIONAL),
        );

        // Keep an author's existing support paragraph instead of repeating it
        // in the generated footer. Never rewrite stored or raw-HTML content.
        if ($mailSupport !== null && stripos(html_entity_decode(strip_tags($body)), $mailSupport['email']) !== false) {
            $mailSupport = null;
        }

        $previous = app()->getLocale();

        try {
            app()->setLocale($locale);

            return (string) app(Markdown::class)->render('mail.template.rendered', [
                'bodyHtml' => $html,
                'mailSupport' => $mailSupport,
            ]);
        } finally {
            app()->setLocale($previous);
        }
    }

    /**
     * The line shown after the subject in an inbox list.
     *
     * Hidden in the body and padded, because without the padding clients pull
     * whatever text comes next into the preview — usually the first heading,
     * which the subject already said.
     */
    private function preheaderHtml(string $preheader): string
    {
        if ($preheader === '') {
            return '';
        }

        return '<div style="display:none;font-size:1px;color:#ffffff;line-height:1px;'
            .'max-height:0;max-width:0;opacity:0;overflow:hidden;">'
            .e($preheader)
            .str_repeat('&#8199;&#65279;&#847; ', 30)
            .'</div>';
    }

    private function resolveLocale(EmailTemplate $template, ?string $locale): string
    {
        $available = $template->locales();

        if ($locale && in_array($locale, $available, true)) {
            return $locale;
        }

        return in_array($template->default_locale, $available, true)
            ? $template->default_locale
            : ($available[0] ?? $template->default_locale);
    }

    private function direction(string $locale): string
    {
        return in_array($locale, ['he', 'ar', 'fa', 'ur'], true) ? 'rtl' : 'ltr';
    }
}
