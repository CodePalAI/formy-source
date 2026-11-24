<?php

use Stevebauman\Purify\Facades\Purify;

it('permits only the reviewed HTML surface without rewriting anchored descriptions', function () {
    $entries = json_decode(file_get_contents(resource_path('data/forms/templates/content-refresh-2026-11-21.json')), true)['templates'];
    $before = json_decode(file_get_contents(base_path('tests/fixtures/template-claims-before.json')), true);
    $elements = explode(' ', 'h1 h2 h3 p ul ol li strong em b i br a table caption thead tbody tr th td figure figcaption img');
    $attributes = ['a' => ['href', 'target', 'rel'], 'th' => ['scope', 'colspan', 'rowspan'], 'td' => ['scope', 'colspan', 'rowspan'], 'img' => ['src', 'alt', 'width', 'height', 'loading', 'decoding']];
    foreach ($entries as $entry) {
        foreach ($entry['columns']['questions'] ?? [] as $question) {
            expect(array_keys($question))->toHaveCount(2);
            expect(array_diff(array_keys($question), ['question', 'answer']))->toBe([]);
            expect(trim(strip_tags($question['question'])))->toBe($question['question']);
            expect(Purify::clean($question['answer']))->toBe($question['answer']);
        }
        foreach (['before', 'after'] as $version) {
            if ($version === 'before' && $entry['id'] === 11) {
                continue;
            }
            $html = $version === 'after' ? $entry['columns']['description'] : $before[$entry['slug']]['description'];
            expect(preg_match('/<(?:script|style|iframe|object|embed|svg|math|form|base|meta|link|template|noscript|textarea|title|xmp|plaintext)|<!--|<!\[cdata\[/i', $html))->toBe(0);
            $parser = new Masterminds\HTML5();
            $fragment = $parser->loadHTMLFragment($html);
            if ($parser->getErrors()) {
                throw new RuntimeException(json_encode($parser->getErrors()));
            }
            $walk = function ($node) use (&$walk, $elements, $attributes) {
                if ($node instanceof DOMComment) {
                    throw new RuntimeException('comment');
                }
                if ($node instanceof DOMElement) {
                    if (! in_array($node->tagName, $elements, true)) {
                        throw new RuntimeException('element ' . $node->tagName);
                    }
                    foreach ($node->attributes as $attr) {
                        if (! in_array($attr->name, array_merge(['id', 'class'], $attributes[$node->tagName] ?? []), true)) {
                            throw new RuntimeException('attribute ' . $attr->name);
                        }
                        if (in_array($attr->name, ['href', 'src'], true)) {
                            $url = trim(html_entity_decode($attr->value, ENT_QUOTES | ENT_HTML5), " \t\n\r\0\x0B\x7f");
                            if (str_contains($url, '\\') || ! preg_match($attr->name === 'src' ? '~^/(?!/)~' : '~^(?:#|/(?!/)|https://)~', $url)) {
                                throw new RuntimeException('url ' . $url);
                            }
                        }
                    }
                    if ($node->hasAttribute('target') && ($node->getAttribute('target') !== '_blank' || ! in_array('noopener', explode(' ', $node->getAttribute('rel')), true))) {
                        throw new RuntimeException('target');
                    }
                }
                foreach ($node->childNodes as $child) {
                    $walk($child);
                }
            };
            $walk($fragment);
        }
    }
});
