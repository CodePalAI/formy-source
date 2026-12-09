<?php

namespace App\Service\Forms;

use App\Service\Email\EmailPlainTextRenderer;

/**
 * Turns the HTML answers in a formatted submission into plain text.
 *
 * A rich-text answer reaches FormSubmissionFormatter as HTML and is flagged
 * `value_is_html` for the email and PDF views that render it. A chat message
 * or a spreadsheet cell is text, so the same answer would otherwise arrive as
 * "<p>…</p>" with its tags and entities printed. Paragraphs, line breaks and
 * list items become line breaks; tags are dropped and entities decoded.
 */
final class HtmlAnswers
{
    /**
     * @param  array<int, array<string, mixed>>  $fields  Output of FormSubmissionFormatter::getFieldsWithValue().
     * @return array<int, array<string, mixed>>
     */
    public static function asText(array $fields): array
    {
        $renderer = app(EmailPlainTextRenderer::class);

        return array_map(function (array $field) use ($renderer) {
            if (!empty($field['value_is_html']) && is_string($field['value'] ?? null)) {
                $field['value'] = $renderer->fromHtml($field['value']);
                unset($field['value_is_html']);
            }

            return $field;
        }, $fields);
    }
}
