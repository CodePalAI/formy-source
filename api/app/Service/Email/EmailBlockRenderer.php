<?php

namespace App\Service\Email;

use Illuminate\Support\Str;
use Stevebauman\Purify\Facades\Purify;

/**
 * Turns a template's block array into the HTML that goes inside the branded
 * mail layout.
 *
 * The security property this class exists to hold: **admin-authored content is
 * only ever data, never source.** Liquid interpolation happens here, on values;
 * the result is assembled into HTML by PHP string building; and the finished
 * HTML is handed to Blade as a *variable*. At no point is anything an admin
 * typed compiled as Blade or evaluated as PHP. Rendering admin copy through
 * Blade would be remote code execution with extra steps, and Liquid is used
 * precisely because it cannot reach the host language.
 *
 * Everything is table-based with inline styles because this output is read by
 * Outlook, which has used Word's rendering engine since 2007 and supports
 * neither flexbox nor `<div>`-based layout reliably. Modern CSS here would look
 * correct in every preview and broken in a large minority of real inboxes.
 */
class EmailBlockRenderer
{
    /**
     * Private-use sentinels marking where an interpolated value landed.
     *
     * Private Use Area, so nothing an admin can reasonably type collides with
     * them, and both are removed before the HTML leaves this class.
     */
    private const MARK_OPEN = "\u{E000}";

    private const MARK_CLOSE = "\u{E001}";

    public const TYPES = ['heading', 'paragraph', 'button', 'divider', 'spacer', 'image', 'list', 'panel', 'html'];

    public function __construct(private readonly LiquidRenderer $liquid)
    {
    }

    /**
     * @param  array  $blocks  Raw blocks as stored on the template.
     * @param  array  $data  The render context: user, form, app, ...
     */
    public function render(array $blocks, array $data, string $direction = 'rtl'): string
    {
        $html = [];

        foreach ($blocks as $block) {
            if (! is_array($block)) {
                continue;
            }

            $rendered = $this->renderBlock($block, $data, $direction);

            if ($rendered !== '') {
                $html[] = $rendered;
            }
        }

        // Joined without blank lines on purpose. The layout passes this slot
        // through CommonMark, which ends an HTML block at the first blank line
        // and would start parsing the rest as Markdown.
        return implode("\n", $html);
    }

    private function renderBlock(array $block, array $data, string $direction): string
    {
        $type = (string) ($block['type'] ?? '');
        $align = $direction === 'rtl' ? 'right' : 'left';

        return match ($type) {
            'heading' => $this->heading($block, $data, $align),
            'paragraph' => $this->paragraph($block, $data, $align),
            'button' => $this->button($block, $data),
            'divider' => $this->divider(),
            'spacer' => $this->spacer($block),
            'image' => $this->image($block, $data),
            'list' => $this->list($block, $data, $direction),
            'panel' => $this->panel($block, $data, $align),
            'html' => $this->html($block, $data),
            default => '',
        };
    }

    private function heading(array $block, array $data, string $align): string
    {
        $text = $this->text($block['text'] ?? '', $data);

        if ($text === '') {
            return '';
        }

        // Clamped to h2/h3: h1 belongs to the header, and anything smaller is
        // indistinguishable from bold body text at mail-client font sizes.
        $level = ((int) ($block['level'] ?? 2)) === 3 ? 3 : 2;
        $size = $level === 2 ? '20px' : '16px';

        return sprintf(
            '<h%d style="margin:0 0 12px 0;font-size:%s;font-weight:700;line-height:1.4;text-align:%s;">%s</h%d>',
            $level,
            $size,
            $align,
            $text,
            $level,
        );
    }

    private function paragraph(array $block, array $data, string $align): string
    {
        $text = $this->text($block['text'] ?? '', $data);

        if ($text === '') {
            return '';
        }

        return sprintf(
            '<p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;text-align:%s;">%s</p>',
            $align,
            $text,
        );
    }

    /**
     * A table-wrapped anchor, not a styled `<a>`.
     *
     * Outlook ignores padding on inline elements, so a plain anchor renders as
     * bare underlined text with no button around it.
     */
    private function button(array $block, array $data): string
    {
        $label = $this->text($block['text'] ?? '', $data);
        $url = $this->url($block['url'] ?? '', $data);

        if ($label === '' || $url === null) {
            return '';
        }

        $color = $this->color($block['color'] ?? null) ?? '#2563eb';
        $align = in_array($block['align'] ?? 'center', ['left', 'right', 'center'], true)
            ? $block['align'] ?? 'center'
            : 'center';

        return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px 0;">'
            .'<tr><td align="'.$align.'">'
            .'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
            .'<td style="background-color:'.$color.';border-radius:6px;">'
            .'<a href="'.$url.'" target="_blank" rel="noopener" '
            .'style="display:inline-block;padding:12px 28px;font-size:15px;font-weight:600;'
            .'color:#ffffff;text-decoration:none;">'.$label.'</a>'
            .'</td></tr></table>'
            .'</td></tr></table>';
    }

    private function divider(): string
    {
        return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:24px 0;">'
            .'<tr><td style="border-top:1px solid #e5e7eb;font-size:0;line-height:0;">&nbsp;</td></tr></table>';
    }

    private function spacer(array $block): string
    {
        $height = (int) ($block['height'] ?? 24);
        $height = max(4, min(96, $height));

        return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">'
            .'<tr><td style="height:'.$height.'px;font-size:0;line-height:0;">&nbsp;</td></tr></table>';
    }

    private function image(array $block, array $data): string
    {
        $src = $this->url($block['src'] ?? '', $data);

        if ($src === null) {
            return '';
        }

        // Always given, even when empty: a decorative image with no `alt` is
        // read aloud as its filename, and images are blocked by default in
        // most clients, so the alt text is what many recipients actually see.
        $alt = $this->text($block['alt'] ?? '', $data);
        $width = (int) ($block['width'] ?? 0);
        $widthAttr = $width > 0 ? ' width="'.min($width, 600).'"' : '';
        $align = in_array($block['align'] ?? 'center', ['left', 'right', 'center'], true)
            ? $block['align'] ?? 'center'
            : 'center';

        $img = '<img src="'.$src.'" alt="'.$alt.'"'.$widthAttr
            .' style="max-width:100%;height:auto;border:0;display:block;" />';

        $href = $this->url($block['href'] ?? '', $data);

        if ($href !== null) {
            $img = '<a href="'.$href.'" target="_blank" rel="noopener">'.$img.'</a>';
        }

        return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 16px 0;">'
            .'<tr><td align="'.$align.'">'.$img.'</td></tr></table>';
    }

    private function list(array $block, array $data, string $direction): string
    {
        $items = array_values(array_filter(
            array_map(fn ($item) => $this->text(is_string($item) ? $item : '', $data), $block['items'] ?? []),
            fn ($item) => $item !== '',
        ));

        if ($items === []) {
            return '';
        }

        $tag = ($block['ordered'] ?? false) ? 'ol' : 'ul';
        $padding = $direction === 'rtl' ? 'padding:0 20px 0 0' : 'padding:0 0 0 20px';
        $body = implode('', array_map(
            fn ($item) => '<li style="margin:0 0 8px 0;">'.$item.'</li>',
            $items,
        ));

        return '<'.$tag.' style="margin:0 0 16px 0;'.$padding.';font-size:15px;line-height:1.7;">'
            .$body.'</'.$tag.'>';
    }

    private function panel(array $block, array $data, string $align): string
    {
        $text = $this->text($block['text'] ?? '', $data);

        if ($text === '') {
            return '';
        }

        $background = $this->color($block['background'] ?? null) ?? '#f3f4f6';

        return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px 0;">'
            .'<tr><td style="background-color:'.$background.';border-radius:6px;padding:16px;'
            .'font-size:15px;line-height:1.7;text-align:'.$align.';">'.$text.'</td></tr></table>';
    }

    /**
     * The escape hatch, sanitised rather than trusted.
     *
     * Liquid runs first so the author can still interpolate variables, then
     * HTMLPurifier rebuilds the markup from its allow-list. Purifying after
     * interpolation is the order that matters: a value containing `<script>`
     * injected into otherwise-clean markup has to be caught too.
     */
    private function html(array $block, array $data): string
    {
        $raw = $this->liquid->render((string) ($block['html'] ?? ''), $data);

        if (trim($raw) === '') {
            return '';
        }

        return Purify::config('email')->clean($raw);
    }

    /**
     * Interpolate into text that may carry a few inline tags.
     *
     * The author is allowed `<b>` mid-sentence; the *data* is not. Escaping the
     * data before Liquid runs is what separates the two, because afterwards the
     * template's own markup and an interpolated form title are the same string
     * and nothing downstream can tell them apart. A form titled `<b>x</b>`
     * arrives as `&lt;b&gt;x&lt;/b&gt;` and stays visible text.
     *
     * The allow-list is then applied by a real parser rather than a regex over
     * entities, which is the other half of the same mistake: un-escaping
     * `&lt;b&gt;` back to `<b>` cannot distinguish a tag the author typed from
     * one that was escaped a moment ago.
     */
    private function text(string $template, array $data): string
    {
        $value = self::resolveIsolates(
            $this->liquid->render(self::isolateInterpolations($template), self::escapeData($data)),
        );

        if (trim($value) === '') {
            return '';
        }

        return nl2br(Purify::config('email_inline')->clean($value), false);
    }

    /**
     * Wrap each prose interpolation in a Unicode isolate.
     *
     * An LTR value dropped into a Hebrew sentence takes the neighbouring
     * punctuation with it: "אפשר לכתוב אלינו ל-{{ app.support_email }}."
     * renders with the full stop at the far left of the line, because the bidi
     * algorithm attaches it to the Latin run rather than to the Hebrew
     * sentence. The same goes for a plan name, an address, or a form titled in
     * English.
     *
     * FSI (U+2068) opens a run whose direction is detected from its own first
     * strong character, and PDI (U+2069) closes it, so the value lays out
     * correctly and stops leaking its direction outward. Both are
     * default-ignorable — nothing renders them — and being characters rather
     * than CSS is what makes them survive clients that strip `unicode-bidi`.
     *
     * Done on the template rather than on the data, because only the template
     * knows where the value lands. Footers hand-author
     * `<a href="{{ unsubscribe_url }}">`, and an isolate inside an href is a
     * broken unsubscribe link — the one link that legally has to work. So an
     * interpolation between `<` and `>` is left exactly as written and only
     * the ones in text are wrapped.
     *
     * A `<` only opens a tag when a tag-name character follows it, so a bare
     * `<` in prose ("עד 5 < 10 שאלות") is read as text and does not disable
     * isolation for the rest of the block.
     *
     * `{% … %}` is never touched: it emits nothing to lay out.
     *
     * Marks rather than wraps, because whether a value needs isolating depends
     * on the value: `resolveIsolates()` makes that call once Liquid has
     * substituted it.
     */
    public static function isolateInterpolations(string $template): string
    {
        $out = '';
        $offset = 0;
        $inTag = false;

        while (preg_match('/<[\/!a-zA-Z]|>|\{\{.*?\}\}/s', $template, $m, PREG_OFFSET_CAPTURE, $offset)) {
            [$token, $at] = $m[0];

            $out .= substr($template, $offset, $at - $offset);
            $offset = $at + strlen($token);

            if ($token[0] === '<' || $token === '>') {
                $inTag = $token[0] === '<';
                $out .= $token;

                continue;
            }

            $out .= $inTag ? $token : self::MARK_OPEN.$token.self::MARK_CLOSE;
        }

        return $out.substr($template, $offset);
    }

    /**
     * Turn the marks into isolates, but only where one is warranted.
     *
     * A Hebrew value in Hebrew prose needs nothing — FSI would detect RTL and
     * change no glyph — so wrapping it only spends two invisible characters
     * and widens the blast radius if some client renders them badly. The
     * isolate goes in when the value carries a strong LTR letter, which is the
     * case that actually misplaces punctuation: an address, a URL, an English
     * plan name, a form titled in English.
     *
     * Digits and currency symbols are left alone deliberately. They are
     * direction-neutral and lay out correctly inside an RTL run on their own.
     *
     * Every mark is consumed either way, so none can reach the recipient.
     */
    private static function resolveIsolates(string $rendered): string
    {
        if (! str_contains($rendered, self::MARK_OPEN)) {
            return $rendered;
        }

        $resolved = preg_replace_callback(
            '/'.self::MARK_OPEN.'(.*?)'.self::MARK_CLOSE.'/su',
            static function (array $m): string {
                // Strong LTR: Latin, Greek, Cyrillic. Anything else — Hebrew,
                // Arabic, digits, punctuation — takes its direction from the
                // surrounding text already.
                //
                // Tested against the decoded value: `escapeData()` has already
                // run, so a `<` is sitting here as `&lt;` and the entity name
                // would otherwise read as Latin content.
                $probe = html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5, 'UTF-8');
                $needsIsolate = preg_match('/[a-zA-Z\x{00C0}-\x{02AF}\x{0370}-\x{04FF}]/u', $probe) === 1;

                return $needsIsolate ? "\u{2068}".$m[1]."\u{2069}" : $m[1];
            },
            $rendered,
        );

        // A failed callback returns null; the unresolved marks are then still
        // stripped rather than mailed out as replacement glyphs.
        return str_replace(
            [self::MARK_OPEN, self::MARK_CLOSE],
            '',
            $resolved ?? $rendered,
        );
    }

    /**
     * HTML-escape every string in a context before it is interpolated.
     *
     * Public because the whole-document template path needs exactly the same
     * treatment: that body is not purified (purifying it would strip the
     * `<html>`/`<head>` an author deliberately supplied), so escaping the data
     * going *into* it is the only thing standing between a form title and
     * markup injected into a customer's email.
     *
     * @param  array<array-key, mixed>  $data
     * @return array<array-key, mixed>
     */
    public static function escapeData(array $data): array
    {
        return array_map(static function (mixed $value): mixed {
            if (is_array($value)) {
                return self::escapeData($value);
            }

            return is_string($value) ? e($value) : $value;
        }, $data);
    }

    /**
     * A link the layout can safely emit.
     *
     * Anything that is not http(s)/mailto/tel is dropped entirely rather than
     * rendered inert, because `javascript:` in an href is the payload, and a
     * visibly broken button is a better outcome than a live one.
     */
    private function url(mixed $value, array $data): ?string
    {
        $url = trim($this->liquid->render((string) $value, $data));

        if ($url === '') {
            return null;
        }

        $scheme = Str::lower((string) parse_url($url, PHP_URL_SCHEME));

        if (! in_array($scheme, ['http', 'https', 'mailto', 'tel'], true)) {
            return null;
        }

        return e($url);
    }

    private function color(mixed $value): ?string
    {
        $color = is_string($value) ? trim($value) : '';

        return preg_match('/^#[0-9a-fA-F]{3,8}$/', $color) === 1 ? $color : null;
    }
}
