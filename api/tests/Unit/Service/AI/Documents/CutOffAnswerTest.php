<?php

use App\Service\AI\Documents\CutOffAnswer;

// The application's error handler, which turns a warning into an exception
// the way production does.
uses(Tests\TestCase::class);

/**
 * B-H12: an answer cut off by its token ceiling stops mid-JSON. What it
 * finished before the cut is kept, and nothing it did not finish.
 */
function cutOffJson(array $answer, string $cutBefore): string
{
    $json = json_encode($answer, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

    return substr($json, 0, strpos($json, $cutBefore));
}

function cutOffBlock(int $number, string $name = 'שאלה'): array
{
    return ['type' => 'text', 'core' => ['ref' => "q_{$number}", 'name' => "{$name} {$number}", 'help' => '']];
}

it('keeps the finished items of a cut list, and the values that closed before it', function () {
    $answer = ['title' => 'הצהרת בריאות', 'color' => '#3B82F6', 'properties' => [cutOffBlock(1), cutOffBlock(2), cutOffBlock(3)], 'clarifications' => []];

    expect(CutOffAnswer::salvage(cutOffJson($answer, '"q_3"'), 'properties'))->toBe([
        'answer' => ['title' => 'הצהרת בריאות', 'color' => '#3B82F6', 'properties' => [cutOffBlock(1), cutOffBlock(2)]],
        'list_closed' => false,
    ]);
});

it('is not fooled by brackets, braces and escaped quotes inside strings', function () {
    $tricky = ['type' => 'nf-text', 'core' => ['ref' => 'intro', 'name' => 'הקדמה "חשובה" [1] {א}'], 'content' => '<p>סעיף \\"3\\" ] } , "</p>'];
    $answer = ['properties' => [$tricky, cutOffBlock(2), cutOffBlock(3)]];

    expect(CutOffAnswer::salvage(cutOffJson($answer, '"q_3"'), 'properties')['answer']['properties'])
        ->toBe([$tricky, cutOffBlock(2)]);
});

it('drops an item cut in the middle of a Hebrew word', function () {
    $json = json_encode(['properties' => [cutOffBlock(1), cutOffBlock(2, 'האם אובחנת במחלת לב')]], JSON_UNESCAPED_UNICODE);
    $cut = mb_substr($json, 0, mb_strpos($json, 'במחלת') + 2);

    expect(CutOffAnswer::salvage($cut, 'properties'))->toBe([
        'answer' => ['properties' => [cutOffBlock(1)]],
        'list_closed' => false,
    ]);
});

it('says the list closed when the cut came after it', function () {
    $answer = ['properties' => [cutOffBlock(1), cutOffBlock(2)], 'notifications' => ['owner_notification' => ['subject' => 'תגובה חדשה']], 'use_captcha' => false];

    expect(CutOffAnswer::salvage(cutOffJson($answer, 'תגובה חדשה'), 'properties'))->toBe([
        'answer' => ['properties' => [cutOffBlock(1), cutOffBlock(2)]],
        'list_closed' => true,
    ]);
});

it('keeps nothing of a list that never started, and nothing of a number that may go on', function (string $cutBefore, array $kept) {
    $answer = ['title' => 'טופס', 'max_submissions_count' => 1200, 'properties' => [cutOffBlock(1)]];

    expect(CutOffAnswer::salvage(cutOffJson($answer, $cutBefore), 'properties'))->toBe(['answer' => $kept, 'list_closed' => false]);
})->with([
    'inside a number' => ['00,', ['title' => 'טופס']],
    'before the list' => ['"properties"', ['title' => 'טופס', 'max_submissions_count' => 1200]],
    'at the list\'s opening' => ['{"type"', ['title' => 'טופס', 'max_submissions_count' => 1200, 'properties' => []]],
]);

it('keeps what closed when the cut comes straight after a key', function (string $text, array $kept, bool $closed) {
    expect(CutOffAnswer::salvage($text, 'properties'))->toBe(['answer' => $kept, 'list_closed' => $closed]);
})->with([
    'after the list' => ['{"title":"טופס","properties":[{"type":"text"}],"clarifications":', ['title' => 'טופס', 'properties' => [['type' => 'text']]], true],
    'at the list' => ['{"title":"טופס","properties":', ['title' => 'טופס'], false],
    'at the list, with a space' => ['{"title":"טופס","properties": ', ['title' => 'טופס'], false],
]);

it('reads an answer that was not cut at all in full', function () {
    $answer = ['title' => 'טופס', 'properties' => [cutOffBlock(1)], 'clarifications' => [], 'use_captcha' => false, 'redirect_url' => null];

    expect(CutOffAnswer::salvage(json_encode($answer, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), 'properties'))
        ->toBe(['answer' => $answer, 'list_closed' => true]);
});

it('has nothing to keep from text that is not an object', function (string $text) {
    expect(CutOffAnswer::salvage($text, 'properties'))->toBeNull();
})->with(['', '   ', '[{"type":"text"}', 'I cannot read this file']);

it('drops what a resumed answer repeated from before the cut', function (array $resumed, array $expected) {
    $kept = [cutOffBlock(1), cutOffBlock(2), cutOffBlock(3)];
    $identity = static fn (array $block) => [$block['type'], $block['core']['name']];

    expect(CutOffAnswer::withoutRepeats($resumed, $kept, $identity))->toBe($expected);
})->with([
    'a step back' => [[cutOffBlock(3), cutOffBlock(4)], [cutOffBlock(4)]],
    'two steps back' => [[cutOffBlock(2), cutOffBlock(3), cutOffBlock(4)], [cutOffBlock(4)]],
    'over from the top' => [[cutOffBlock(1), cutOffBlock(2), cutOffBlock(3), cutOffBlock(4)], [cutOffBlock(4)]],
    'carried straight on' => [[cutOffBlock(4), cutOffBlock(5)], [cutOffBlock(4), cutOffBlock(5)]],
    'a field the page asks again' => [[cutOffBlock(1), cutOffBlock(4)], [cutOffBlock(1), cutOffBlock(4)]],
]);
