<?php

use App\Service\Studio\StudioArabic;

/*
 * R4 #1: the API reads Arabic as the docs-engine does, so a question's count
 * is the count a change finds. The engine's shared vectors are run here as
 * the engine runs them (services/docs-engine/tests/test_arabic.py): a span
 * is the source's own characters, in code points as Python counts them.
 */
function studioArabicVectors(): ?array
{
    $path = dirname(__DIR__, 5) . '/services/docs-engine/tests/fixtures/arabic-vectors.json';

    return is_file($path) ? json_decode((string) file_get_contents($path), true, flags: JSON_THROW_ON_ERROR) : null;
}

it('folds every one of the engine\'s vectors as the engine does', function () {
    $vectors = studioArabicVectors() ?? $this->markTestSkipped('the docs-engine\'s Arabic vectors are not in this tree');

    expect($vectors['fold'])->not->toBeEmpty();
    foreach ($vectors['fold'] as $case) {
        expect(StudioArabic::fold($case['in']))->toBe($case['out'], 'fold ' . $case['in']);
    }
});

it('finds every one of the engine\'s vectors where the engine does, with its proclitics and replacement', function () {
    $vectors = studioArabicVectors() ?? $this->markTestSkipped('the docs-engine\'s Arabic vectors are not in this tree');

    expect($vectors['match'])->not->toBeEmpty();
    foreach ($vectors['match'] as $case) {
        $where = $case['phrase'] . ' | ' . $case['text'];
        $found = StudioArabic::find($case['text'], $case['phrase']);
        $got = array_map(static fn (array $match) => [
            'start' => mb_strlen(substr($case['text'], 0, $match['start'])),
            'end' => mb_strlen(substr($case['text'], 0, $match['end'])),
            'text' => $match['text'],
            'conj' => $match['conj'],
            'prep' => $match['prep'],
            'fused_article' => $match['fused'],
            'variant' => StudioArabic::inflect($match, $case['phrase']),
            'replacement' => StudioArabic::inflect($match, $case['replace']),
        ], $found);

        expect($got)->toBe($case['matches'], $where)
            ->and(StudioArabic::languageOf($case['text']))->toBe($case['language'], $where);

        // A question counts on the folded copy and shows the source: the same matches either way.
        $folded = StudioArabic::fold($case['text']);
        preg_match_all(StudioArabic::phraseRegex($case['phrase']), $folded, $fast, PREG_OFFSET_CAPTURE);
        $spans = array_map(static fn (array $match) => [$match[1], $match[1] + strlen($match[0])], $fast[0]);
        expect(StudioArabic::sourceSpans($case['text'], $spans))
            ->toBe(array_map(static fn (array $match) => [$match['start'], $match['end']], $found), $where);
    }
});

it('reads a phrase\'s language as the engine does, never a byte order mark as Arabic', function () {
    expect(StudioArabic::languageOf('مؤسسة התאמה'))->toBe('ar')
        ->and(StudioArabic::languageOf('המוסד לביטוח לאומי'))->toBe('he')
        ->and(StudioArabic::languageOf("\u{FEFF}המוסד"))->toBe('he')
        ->and(StudioArabic::languageOf('BTL 2026'))->toBe('other')
        ->and(StudioArabic::isArabic('ﻣﺆﺳﺴﺔ'))->toBeTrue()
        ->and(StudioArabic::find('המוסד לביטוח לאומי', 'مؤسسة التأمين الوطني'))->toBe([]);
});

it('keeps the statutes and levies named after an Arabic name the library prints, and nothing it does not', function () {
    $texts = [
        'a' => 'يحق لك بموجب قانون التأمين الوطني أن تطلب من التأمين الوطني دفع المخصصات.',
        // Its hamza dropped, and its ب, as the forms print them.
        'b' => 'وفق انظمة التأمين الوطني، وبرسوم التأمين الوطني.',
        'c' => 'נא לפנות לביטוח הלאומי.',
    ];

    expect(\App\Service\Studio\StudioProtectedNames::arabic('التأمين الوطني', $texts))->toBe(['قانون التأمين الوطني', 'أنظمة التأمين الوطني', 'رسوم التأمين الوطني'])
        ->and(\App\Service\Studio\StudioProtectedNames::arabic('مؤسسة التأمين الوطني', $texts))->toBe([])
        ->and(\App\Service\Studio\StudioProtectedNames::arabic('التأمين', $texts))->toBe([]);
});

it('writes a replacement as it is for a match counted before its proclitics were kept', function () {
    expect(StudioArabic::inflect(['text' => 'مؤسسة التأمين الوطني'], 'التأمين الوطني'))->toBe('التأمين الوطني');
});

it('keeps the article\'s fused ل and every proclitic in a replacement', function () {
    $at = static fn (string $text) => StudioArabic::find($text, 'مؤسسة التأمين الوطني')[0];

    expect(StudioArabic::inflect($at('لمؤسسة التأمين الوطني'), 'التأمين الوطني'))->toBe('للتأمين الوطني')
        ->and(StudioArabic::inflect($at('وبمؤسسة التأمين الوطني'), 'التأمين الوطني'))->toBe('وبالتأمين الوطني')
        ->and(StudioArabic::inflect($at('ﻣﺆﺳﺴﺔ ﺍﻟﺘﺄﻣﻴﻦ ﺍﻟﻮﻃﻨﻲ'), 'التأمين الوطني'))->toBe('التأمين الوطني')
        ->and(StudioArabic::inflect($at('لمؤسسة التأمين الوطني'), ''))->toBe('');
});

it('writes a replacement in the form\'s own spelling of the words it keeps, as the engine does (arabic.respell)', function () {
    // Each checked against the engine's own arabic.respell on October 22.
    expect(StudioArabic::respell('التأمين الوطني', 'مؤسسة التامين الوطني'))->toBe('التامين الوطني')
        ->and(StudioArabic::respell('التأمين الوطني', 'ﻣﺆﺳﺴﺔ ﺍﻟﺘﺄﻣﻴﻦ ﺍﻟﻮﻃﻨﻲ'))->toBe('التأمين الوطني')
        ->and(StudioArabic::respell('التأمين الوطني', 'مؤسّسة التأمين الوطنيّ'))->toBe('التأمين الوطنيّ')
        ->and(StudioArabic::respell('التأمين الوطني', "لمؤسسة التامين\nالوطني"))->toBe('التامين الوطني')
        ->and(StudioArabic::respell('مؤسسة الضمان', 'لمؤسسة التأمين الوطني'))->toBe('مؤسسة الضمان')
        ->and(StudioArabic::respell('التأمين الوطني', 'مؤ سسة التامين الوطن ي'))->toBe('التامين الوطني')
        ->and(StudioArabic::respell('', 'مؤسسة التأمين الوطني'))->toBe('')
        // Presentation forms as the letters they show, its hamza and marks as printed, its spacing one space.
        ->and(StudioArabic::asPrinted("ﻣﺆﺳﺴﺔ  ﺍﻟﺘﺄﻣﻴﻦ\nالوطنيّ"))->toBe('مؤسسة التأمين الوطنيّ');
});

it('reads a whole extracted document in a few megabytes, finding what it says where it says it (FORMY-PHP-52)', function () {
    // A character-by-character map held as arrays cost some 150 bytes a byte:
    // 900 KB of Arabic peaked at 141 MB, past the API's 128 MB, and the chat
    // turn reading it died at StudioArabic.php while mapping.
    $line = "يحق لك بموجب قانون الضمان أن تطلب دفع المخصصات المستحقة لك حسب الأنظمة المعمول بها.\n";
    $text = str_repeat($line, 6000) . 'وللتأمين الوطنيّ';
    $tail = strlen('وللتأمين الوطنيّ');

    memory_reset_peak_usage();
    $before = memory_get_usage();
    $found = StudioArabic::find($text, 'التأمين الوطني');
    $absent = StudioArabic::find($text, 'مؤسسة غير موجودة');
    $peak = memory_get_peak_usage() - $before;

    expect($found)->toBe([[
        'start' => strlen($text) - $tail,
        'end' => strlen($text),
        'text' => 'وللتأمين الوطنيّ',
        'conj' => 'و',
        'prep' => 'ل',
        'fused' => true,
    ]])
        ->and($absent)->toBe([])
        ->and($peak)->toBeLessThan(16 * 1024 * 1024);
});

it('maps a span of the folded copy back over presentation forms, a mark on the last letter and the text\'s end', function () {
    expect(StudioArabic::sourceSpans('ﻣﺆﺳﺴﺔ التأمين', [[0, 2], [0, 10]]))->toBe([[0, 3], [0, 15]])
        ->and(StudioArabic::find("مؤسسة الضمانّ\u{200F}", 'مؤسسة الضمان')[0]['text'])->toBe("مؤسسة الضمانّ\u{200F}")
        ->and(StudioArabic::find('مؤسسة الضمان، ثم', 'مؤسسة الضمان')[0]['text'])->toBe('مؤسسة الضمان')
        ->and(StudioArabic::sourceSpans('', [[0, 1]]))->toBe([[0, 0]]);
});
