<?php

use App\Service\AI\Documents\TextSegmenter;

it('returns a short text whole', function () {
    expect((new TextSegmenter())->segments("  שם מלא:\nטלפון:  ", 3000))->toBe(["שם מלא:\nטלפון:"]);
});

it('cuts a long text into even pieces at paragraph boundaries', function () {
    $paragraphs = [];
    for ($index = 1; $index <= 60; $index++) {
        $paragraphs[] = "שאלה {$index}: " . trim(str_repeat('תיאור מפורט של השאלה ', 5));
    }
    $text = implode("\n\n", $paragraphs);

    $segments = (new TextSegmenter())->segments($text, 3000);

    expect(count($segments))->toBe((int) round(mb_strlen($text) / 3000));

    foreach ($segments as $segment) {
        expect($segment)->toMatch('/^שאלה \d+:/u')
            ->and(mb_strlen($segment))->toBeLessThanOrEqual((int) (ceil(mb_strlen($text) / count($segments)) * 1.2));
    }

    // Nothing is lost or repeated: the pieces are the text, in order.
    expect(implode("\n\n", $segments))->toBe($text);
});

it('does not leave a scrap for a call of its own', function () {
    $text = str_repeat("שאלה קצרה אחת.\n", 400);

    $segments = (new TextSegmenter())->segments(trim($text), 3000);
    $lengths = array_map('mb_strlen', $segments);

    expect(min($lengths))->toBeGreaterThan(1500);
});

it('never cuts inside a word', function () {
    $text = str_repeat('מילה ', 2000);

    foreach ((new TextSegmenter())->segments($text, 3000) as $segment) {
        expect($segment)->toMatch('/^(מילה ?)+$/u');
    }
});
