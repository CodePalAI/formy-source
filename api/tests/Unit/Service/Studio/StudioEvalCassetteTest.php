<?php

use App\Service\Studio\StudioChat;

uses(Tests\TestCase::class);

/**
 * The model's answers from the production eval (workspace 404, the BTL demo
 * library, gpt-6.1-sol; recorded by `studio:eval 404 --record`), replayed
 * against today's validation. Whatever the pipeline accepted then it must
 * accept now, with the same intent: a stricter validator would send the model
 * back on answers that were fine. The counts need the production library and
 * are judged there, by `studio:eval 404 --replay`.
 */
function cassetteFolders(mixed $value, array &$folders): void
{
    if (! is_array($value)) {
        return;
    }
    foreach ($value as $key => $item) {
        if ($key === 'folders' && is_array($item)) {
            array_push($folders, ...array_filter($item, 'is_string'));
        } else {
            cassetteFolders($item, $folders);
        }
    }
}

it('still accepts every understanding the model gave on the production library, with the same intent', function () {
    $tapes = json_decode(file_get_contents(base_path('tests/fixtures/studio-eval-cassette.json')), true)['tapes'];
    $cases = collect(require resource_path('studio/eval/golden.php'))->keyBy('id');
    $validate = new ReflectionMethod(StudioChat::class, 'validUnderstanding');
    $chat = app(StudioChat::class);

    $folders = [];
    cassetteFolders($tapes, $folders);
    $catalogue = ['folders' => array_map(static fn (string $name) => ['name' => $name, 'documents' => 1], array_values(array_unique($folders)))];

    $problems = [];
    foreach ($tapes as $key => $calls) {
        $case = $cases[explode('#', $key)[0]];
        $understood = array_values(array_filter($calls, static fn (array $call) => $call['call'] === 'understand'));
        $answer = end($understood)['answer'];

        try {
            $out = $validate->invoke($chat, $answer, $case['message'], $catalogue, implode("\n", [...($case['before'] ?? []), $case['message']]));
            if ($out['intent'] !== $answer['intent']) {
                $problems[] = "{$key}: {$answer['intent']} became {$out['intent']}";
            }
        } catch (InvalidArgumentException $exception) {
            $problems[] = "{$key}: " . $exception->getMessage();
        }
    }

    expect($tapes)->toHaveCount(60)
        ->and($problems)->toBe([]);
});

it('asks none of the readings sol gave on the production library again over the logo, the switch on or off (K8, Q6, C8, D5, DEMO5)', function () {
    $tapes = json_decode(file_get_contents(base_path('tests/fixtures/studio-eval-cassette.json')), true)['tapes'];
    $cases = collect(require resource_path('studio/eval/golden.php'))->keyBy('id');
    $first = static fn (string $id) => collect($tapes["{$id}#0"])->firstWhere('call', 'understand')['answer'];

    // Not one recorded reading is a question of which logo, so none would be asked again: sol's
    // turns take the calls they took, whatever studio:own-logo says.
    $asked = [];
    foreach ($tapes as $key => $calls) {
        foreach ($calls as $call) {
            if ($call['call'] === 'understand' && \App\Service\Studio\StudioOwnLogo::asksWhichLogo($call['answer'], 'החליפו את הלוגו')) {
                $asked[] = $key;
            }
        }
    }
    expect($asked)->toBe([])
        ->and(array_map(static fn (string $id) => $first($id)['intent'], ['K8', 'Q6', 'C8', 'D5']))->toBe(['unsupported', 'question', 'change', 'change'])
        ->and(collect($first('C8')['ops'])->pluck('op')->all())->toBe(['replace_logo'])
        ->and(collect($first('D5')['ops'])->pluck('op')->all())->toBe(['rename_entity', 'replace_logo']);

    // Their words: taking the logo out and asking about it are never a replacement, whatever a model
    // asks; the three to replace it are, should a model ask which logo. DEMO5, added after the
    // recording, has no tape: its words with D5's reading are asked nothing again.
    $replaces = fn (string $id) => \App\Service\Studio\StudioOwnLogo::replacesLogo($cases[$id]['message']);
    expect(array_map($replaces, ['K8', 'Q6', 'C8', 'D5', 'DEMO5']))->toBe([false, false, true, true, true])
        ->and(\App\Service\Studio\StudioOwnLogo::asksWhichLogo($first('D5'), $cases['DEMO5']['message']))->toBeFalse();
});

it('reads none of the questions sol answered on the production library otherwise, now that two wordings of one term are either (DEMO-CHK)', function () {
    $tapes = json_decode(file_get_contents(base_path('tests/fixtures/studio-eval-cassette.json')), true)['tapes'];
    $cases = collect(require resource_path('studio/eval/golden.php'))->keyBy('id');
    $validate = new ReflectionMethod(StudioChat::class, 'validUnderstanding');
    $alternatives = new ReflectionMethod(StudioChat::class, 'withAlternatives');
    $chat = app(StudioChat::class);

    $folders = [];
    cassetteFolders($tapes, $folders);
    $catalogue = ['folders' => array_map(static fn (string $name) => ['name' => $name, 'documents' => 1], array_values(array_unique($folders)))];

    $questions = 0;
    $changed = [];
    foreach ($tapes as $key => $calls) {
        $case = $cases[explode('#', $key)[0]];
        foreach ($calls as $call) {
            if ($call['call'] !== 'understand') {
                continue;
            }
            try {
                $understood = $validate->invoke($chat, $call['answer'], $case['message'], $catalogue, implode("\n", [...($case['before'] ?? []), $case['message']]));
            } catch (InvalidArgumentException) {
                continue;
            }
            $questions += $understood['intent'] === 'question' ? 1 : 0;
            $trace = [];
            if ($alternatives->invokeArgs(null, [$understood, $case['message'], &$trace]) !== $understood) {
                $changed[] = $key;
            }
        }
    }

    // Every question sol read, the same reading: it asks for a term's wordings as either already.
    expect($questions)->toBeGreaterThanOrEqual(15)
        ->and($changed)->toBe([]);
});

it('reads DEMO-CHK as gpt-6-sol answered it, and its failing reading as the one it answers best (October 24)', function () {
    // B's recording of DEMO-CHK on gpt-6-sol, three runs, each 168 forms on 404.
    $tapes = json_decode(file_get_contents(base_path('tests/fixtures/studio-demochk-gpt-6-sol.json')), true)['tapes'];
    $message = collect(require resource_path('studio/eval/golden.php'))->firstWhere('id', 'DEMO-CHK')['message'];
    $validate = new ReflectionMethod(StudioChat::class, 'validUnderstanding');
    $alternatives = new ReflectionMethod(StudioChat::class, 'withAlternatives');
    $chat = app(StudioChat::class);
    $read = function (array $answer) use ($validate, $alternatives, $chat, $message): array {
        $understood = $validate->invoke($chat, $answer, $message, ['folders' => []], $message);
        $trace = [];

        return [$understood, $alternatives->invokeArgs(null, [$understood, $message, &$trace]), $trace];
    };
    $answers = array_map(static fn (array $calls) => collect($calls)->firstWhere('call', 'understand')['answer'], array_values($tapes));

    // Its three passing readings, as they were: «פקס» alone (#0), or «פקס» or «פקסימיליה» (#1, #2).
    foreach ($answers as $index => $answer) {
        [$understood, $repaired, $trace] = $read($answer);
        expect($repaired)->toBe($understood, "#{$index}")->and($trace)->toBe([]);
    }

    // The failing one (21:01, «…"פקס" … ו"פקסימיליה" ואינם מזכירים…», 0 forms): #0 with the «פקסימיליה» it added in `all`.
    $failing = $answers[0];
    array_splice($failing['query']['all'], 1, 0, [['phrase' => 'פקסימיליה', 'morphology' => 'he_prefixes', 'digits_flexible' => false, 'not' => null]]);
    [$understood, $repaired, $trace] = $read($failing);
    [, $canonical] = $read($answers[2]);
    // What a query asks for, each condition by its words: the Arabic each run proposed aside.
    $asks = static fn (array $query) => [
        'all' => array_map(static fn (array $term) => isset($term['not']) ? 'not ' . $term['not']['phrase'] : $term['phrase'], $query['all']),
        'any' => array_column($query['any'], 'phrase'),
        'filters' => $query['filters'],
    ];

    expect(array_column($understood['query']['all'], 'phrase'))->toBe(['פקס', 'פקסימיליה'])
        // Repaired, it asks what gpt-6-sol asks at its best, and sol: 168 on 404.
        ->and($asks($repaired['query']))->toBe($asks($canonical['query']))
        ->and($asks($repaired['query'])['any'])->toBe(['פקס', 'פקסימיליה'])
        ->and($trace['repaired']['alternatives'])->toBe([['family' => 'fax', 'any' => ['פקס', 'פקסימיליה']]]);
});
