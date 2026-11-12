<?php

namespace App\Service\Email;

use DOMDocument;
use DOMNode;
use DOMText;

/**
 * Derives the `text/plain` half of a multipart email from the HTML half.
 *
 * Every message we send needs both parts. A mailbox provider reads an
 * HTML-only message as a weak authenticity signal, some corporate gateways
 * strip the HTML part outright, and a screen reader or a watch face often gets
 * handed the text part regardless of what the client could have rendered. A
 * message whose text part is missing is, for those recipients, a blank email.
 *
 * Derived from the finished HTML rather than re-walked from the template's
 * blocks, which is the decision that matters here. The blocks are only the
 * body: the unsubscribe link, the advertiser identity and the support line are
 * added afterwards by the layout. Rebuilding text from blocks would silently
 * drop exactly the parts that are legally required to be present, and would
 * then drift from the HTML every time the layout changed. One input, one
 * output, nothing to keep in sync.
 *
 * Parsed rather than regex-stripped, because the source is table-based layout
 * for Outlook's sake. `strip_tags()` over a nested table returns every cell's
 * text welded into one paragraph.
 */
class EmailPlainTextRenderer
{
    /**
     * Tags whose boundaries are line breaks in text.
     */
    private const BLOCK = [
        'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'tr', 'td', 'table', 'li', 'ul', 'ol', 'blockquote', 'hr',
    ];

    /**
     * Tags that carry no readable text.
     */
    private const SKIP = ['style', 'script', 'head', 'title', 'meta', 'link'];

    /**
     * The list marker. A real bullet, not an asterisk: every mail client in use
     * is UTF-8, and `*` reads as emphasis in a message people also see rendered.
     */
    private const BULLET = '• ';

    public function fromHtml(string $html): string
    {
        if (trim($html) === '') {
            return '';
        }

        $document = new DOMDocument();
        $previous = libxml_use_internal_errors(true);

        try {
            // The XML declaration is what tells libxml the bytes are UTF-8;
            // without it the parser assumes Latin-1 and mangles every Hebrew
            // character in the message.
            $document->loadHTML(
                '<?xml encoding="UTF-8" ?>'.$html,
                LIBXML_NOERROR | LIBXML_NOWARNING,
            );
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($previous);
        }

        $out = '';
        $links = [];
        $this->walk($document, $out, $links);
        $this->flush($out, $links);

        return $this->normalise($out);
    }

    /**
     * @param  array<int, string>  $links  Targets gathered from the block being walked.
     */
    private function walk(DOMNode $node, string &$out, array &$links): void
    {
        foreach ($node->childNodes ?? [] as $child) {
            if ($child instanceof DOMText) {
                $out .= $child->nodeValue ?? '';

                continue;
            }

            if ($child->nodeType !== XML_ELEMENT_NODE) {
                continue;
            }

            $tag = strtolower($child->nodeName);

            if (in_array($tag, self::SKIP, true) || $this->isHidden($child)) {
                continue;
            }

            if ($tag === 'br') {
                $out .= "\n";

                continue;
            }

            if ($tag === 'img') {
                $this->image($child, $out);

                continue;
            }

            if (! in_array($tag, self::BLOCK, true)) {
                if ($tag === 'a') {
                    $this->collect($child, $links);
                }

                $this->walk($child, $out, $links);

                continue;
            }

            // A block gets its own link buffer so its targets land underneath
            // it rather than after some later paragraph.
            $nested = [];
            $out .= "\n";

            if ($tag === 'li') {
                $out .= self::BULLET;
            }

            $this->walk($child, $out, $nested);
            $this->flush($out, $nested);
            $out .= "\n";
        }
    }

    /**
     * Note a link's target for printing once the surrounding block has ended.
     *
     * Not printed where the link sits, which is the point. A bare URL is a
     * strong left-to-right run; dropped mid-sentence in Hebrew it drags the
     * neighbouring punctuation to the wrong end of the line — the same failure
     * the HTML side spends Unicode isolates avoiding, except plain text has no
     * markup to isolate with. Breaking the line there instead is no better: it
     * leaves the rest of the sentence, and often a lone full stop, stranded
     * below the URL.
     *
     * So the prose stays whole and its targets follow it, each alone on a line
     * — which is also the shape every mail client's link detector recognises.
     */
    private function collect(DOMNode $node, array &$links): void
    {
        $href = trim($this->attribute($node, 'href'));

        if ($href === '' || ! preg_match('#^(https?://|mailto:)#i', $href)) {
            return;
        }

        // The label already is the address; printing it twice reads as an error.
        if (trim($node->textContent) === $href || 'mailto:'.trim($node->textContent) === $href) {
            return;
        }

        // The masthead is chrome: a logo linking home, carrying no message.
        // Printed, it would put a URL above the greeting of every email.
        if ($this->isMasthead($node)) {
            return;
        }

        $links[] = $href;
    }

    /**
     * @param  array<int, string>  $links
     */
    private function flush(string &$out, array &$links): void
    {
        if ($links === []) {
            return;
        }

        // One break in, then a line each: two targets from the same sentence
        // belong together, not separated as if they were different thoughts.
        $out .= "\n".implode("\n", array_unique($links))."\n";

        $links = [];
    }

    private function isMasthead(DOMNode $node): bool
    {
        for ($parent = $node->parentNode; $parent !== null; $parent = $parent->parentNode) {
            $classes = preg_split('/\s+/', strtolower($this->attribute($parent, 'class'))) ?: [];

            if (in_array('header', $classes, true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * An image becomes its alt text, and nothing when it has none.
     *
     * The alt text is the image for a text reader in the same way it is for a
     * client with remote images turned off. A decorative image with no alt has
     * nothing to say, so it says nothing rather than leaving a stray bracket.
     */
    private function image(DOMNode $node, string &$out): void
    {
        $alt = trim($this->attribute($node, 'alt'));

        if ($alt === '') {
            return;
        }

        $out .= "\n".$alt."\n";
    }

    private function isHidden(DOMNode $node): bool
    {
        $style = strtolower(str_replace(' ', '', $this->attribute($node, 'style')));

        return str_contains($style, 'display:none');
    }

    private function attribute(DOMNode $node, string $name): string
    {
        return $node instanceof \DOMElement ? $node->getAttribute($name) : '';
    }

    /**
     * Whitespace is the only structure plain text has, so it has to be exact.
     */
    private function normalise(string $text): string
    {
        // Spacer and divider cells are a single non-breaking space; left as-is
        // they are invisible content that stops a line counting as blank.
        $text = str_replace(["\u{00A0}", "\r\n", "\r"], [' ', "\n", "\n"], $text);

        // Padding from a hidden preheader should already have been skipped with
        // its container; these are cheap to remove and awful to leave behind.
        $text = str_replace(["\u{2007}", "\u{FEFF}", "\u{034F}"], '', $text);

        $lines = array_map(
            fn (string $line) => trim(preg_replace('/[ \t]+/', ' ', $line) ?? ''),
            explode("\n", $text),
        );

        $out = [];

        foreach ($lines as $index => $line) {
            // One blank line separates blocks; a table-based layout otherwise
            // produces a dozen in a row, one per nested cell that closed.
            if ($line === '' && ($out === [] || end($out) === '')) {
                continue;
            }

            // A list is one thought. Spacing its items apart the way whole
            // sections are spaced breaks it into unrelated fragments.
            if ($line === '' && str_starts_with((string) end($out), self::BULLET)
                && str_starts_with($this->nextFilled($lines, $index), self::BULLET)) {
                continue;
            }

            $out[] = $line;
        }

        return trim(implode("\n", $out));
    }

    /**
     * @param  array<int, string>  $lines
     */
    private function nextFilled(array $lines, int $from): string
    {
        for ($i = $from + 1, $n = count($lines); $i < $n; $i++) {
            if ($lines[$i] !== '') {
                return $lines[$i];
            }
        }

        return '';
    }
}
