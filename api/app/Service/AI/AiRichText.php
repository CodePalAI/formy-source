<?php

namespace App\Service\AI;

use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\HtmlPurifier\OpenFormsHtmlDefinition;
use HTMLPurifier;
use HTMLPurifier_Config;
use League\CommonMark\Extension\CommonMark\Node\Block\FencedCode;
use League\CommonMark\Extension\CommonMark\Node\Block\HtmlBlock;
use League\CommonMark\Extension\CommonMark\Node\Block\IndentedCode;
use League\CommonMark\Extension\CommonMark\Node\Inline\HtmlInline;
use League\CommonMark\Extension\Table\Table;
use League\CommonMark\GithubFlavoredMarkdownConverter;
use League\CommonMark\Node\Block\Document;
use League\CommonMark\Node\Block\Paragraph;
use League\CommonMark\Node\Inline\Text;
use Stevebauman\Purify\Facades\Purify;

final class AiRichText
{
    public const PROMPT_GUIDANCE = <<<'TEXT'
        Rich-text copy may use Markdown or supported HTML. This applies to nf-text.content,
        field help, rich_text.prefill, submitted_text, and notification email_content.
        Use real Markdown tables with a header, a | --- | separator row, and the same number
        of cells in each row. Put row numbers in their own cell, not in a numbered list.
        Do not wrap rich-text copy in a Markdown/HTML code fence.
        Keep field names, placeholders, option labels, button labels, formulas, and non-rich-text
        prefills as plain values. Preserve existing HTML and field-mention spans when editing.
        TEXT;

    public static function block(array $block): array
    {
        $type = is_string($block['type'] ?? null) ? $block['type'] : '';
        $keys = $type === 'nf-text' ? ['content'] : (str_starts_with($type, 'nf-') ? [] : ['help']);
        if ($type === 'rich_text') {
            $keys[] = 'prefill';
        }
        $block = self::values($block, $keys);

        if ($type === 'repeater' && is_array($block['repeater']['fields'] ?? null)) {
            $block['repeater']['fields'] = array_map(
                static fn ($child) => is_array($child) ? self::block($child) : $child,
                $block['repeater']['fields'],
            );
        }

        return $block;
    }

    public static function form(array $form): array
    {
        $form = self::values($form, ['submitted_text', 'closed_text', 'max_submissions_reached_text']);
        foreach (['owner_notification', 'respondent_confirmation'] as $section) {
            if (is_array($form['notifications'][$section] ?? null)) {
                $form['notifications'][$section] = self::values($form['notifications'][$section], ['email_content']);
            }
        }

        return $form;
    }

    private static function values(array $data, array $keys): array
    {
        foreach ($keys as $key) {
            if (is_string($data[$key] ?? null)) {
                $data[$key] = self::toHtml($data[$key]);
            }
        }

        return $data;
    }

    public static function toHtml(string $value): string
    {
        // These are instructions to the chat applier, not respondent copy.
        // Formatting them would prevent the applier restoring the full text.
        if (trim($value) === '' || str_contains($value, FormChatEditPrompt::UNCHANGED_MARKER)
            || str_contains($value, FormChatEditPrompt::ABRIDGED_MARKER)) {
            return $value;
        }

        $converter = new GithubFlavoredMarkdownConverter([
            'html_input' => 'allow',
            'allow_unsafe_links' => false,
            'max_nesting_level' => 50,
            'renderer' => ['soft_break' => "<br>\n"],
        ]);
        $result = $converter->convert($value);
        $markdown = self::repairPipeTables($value, $result->getDocument());
        if ($markdown !== $value) {
            $result = $converter->convert($markdown);
        }

        $html = rtrim($result->getContent(), "\n");
        $first = $result->getDocument()->firstChild();
        if ($first instanceof HtmlBlock && $first->next() === null) {
            $html = $value;
        } elseif ($first instanceof Paragraph && $first->next() === null) {
            $plain = true;
            foreach ($first->children() as $child) {
                if (! $child instanceof Text && ! $child instanceof HtmlInline) {
                    $plain = false;
                    break;
                }
            }
            if ($plain) {
                // Do not add a paragraph to a plain value or existing inline
                // HTML. Keep the wrapper when Markdown escapes were consumed,
                // so a second pass cannot reinterpret their literal markers.
                $inline = substr($html, 3, -4);
                if ($inline === trim($value)
                    || $inline === htmlspecialchars(trim($value), ENT_NOQUOTES | ENT_SUBSTITUTE, 'UTF-8')) {
                    $html = $value;
                }
            }
        }

        // CommonMark emits <del>; Quill's strike format stores <s>.
        return self::clean(str_replace(['<del>', '</del>'], ['<s>', '</s>'], $html));
    }

    private static function clean(string $html): string
    {
        if (app()->bound('purify')) {
            return Purify::clean($html);
        }

        // Blueprint processing also runs without a Laravel application. Reuse
        // the save-time allowlist, without requiring a cache or filesystem disk.
        static $purifier;
        if ($purifier === null) {
            $settings = (require dirname(__DIR__, 3) . '/config/purify.php')['configs']['default'];
            $config = HTMLPurifier_Config::create($settings + ['Cache.DefinitionImpl' => null]);
            OpenFormsHtmlDefinition::apply($config->getHTMLDefinition(true));
            $purifier = new HTMLPurifier($config);
        }

        return $purifier->purify($html);
    }

    private static function repairPipeTables(string $markdown, Document $document): string
    {
        $protected = [];
        foreach ($document->iterator() as $node) {
            if ($node instanceof FencedCode || $node instanceof IndentedCode
                || $node instanceof HtmlBlock || $node instanceof Table) {
                for ($line = $node->getStartLine(); $line <= $node->getEndLine(); $line++) {
                    $protected[$line - 1] = true;
                }
            }
        }

        $lines = preg_split('/\r\n|\r|\n/', $markdown);
        $output = [];
        for ($i = 0, $count = count($lines); $i < $count; $i++) {
            $header = self::cells($lines[$i]);
            if (isset($protected[$i]) || count($header) < 3
                || preg_match('/^(?: {4}|\t|[-*+] |#{1,6} [^|])/', $lines[$i])) {
                $output[] = $lines[$i];
                continue;
            }

            $rows = [];
            $end = $i + 1;
            while ($end < $count && ! isset($protected[$end]) && str_contains($lines[$end], '|')) {
                $cells = self::cells($lines[$end]);
                if ($header[0] === '#' && count($cells) === count($header) - 1
                    && preg_match('/^(\d+)[.)]\s+(.+)$/u', $cells[0], $numbered)) {
                    $cells[0] = $numbered[2];
                    array_unshift($cells, $numbered[1]);
                }
                if (count($cells) !== count($header)
                    || preg_match('/^:?-+:?$/', $cells[0])) {
                    $rows = [];
                    break;
                }
                $rows[] = $cells;
                $end++;
            }

            if ($rows === []) {
                $output[] = $lines[$i];
                continue;
            }

            $output[] = '| ' . implode(' | ', $header) . ' |';
            $output[] = '| ' . implode(' | ', array_fill(0, count($header), '---')) . ' |';
            foreach ($rows as $cells) {
                $output[] = '| ' . implode(' | ', $cells) . ' |';
            }
            // End the repaired table explicitly: CommonMark otherwise accepts
            // following prose as lazy rows and pulls invoice totals into cells.
            $output[] = '';
            $i = $end - 1;
        }

        return implode("\n", $output);
    }

    private static function cells(string $line): array
    {
        $line = trim($line);
        if (str_starts_with($line, '|')) {
            $line = substr($line, 1);
        }
        if (str_ends_with($line, '|') && ! str_ends_with($line, '\\|')) {
            $line = substr($line, 0, -1);
        }

        return array_map('trim', preg_split('/(?<!\\\\)\|/', $line));
    }
}
