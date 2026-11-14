<?php

use App\Service\Fireberry\Returns\DiffEngine;

/*
| The write-back rules, pinned by the vectors the Fireberry component's
| TypeScript engine reads too, so the browser and the server can never
| disagree about what overwrites a card.
*/

dataset('fireberry diff vectors', function () {
    $file = dirname(__DIR__, 4) . '/integrations/fireberry/test-vectors/diff.json';
    $vectors = json_decode((string) file_get_contents($file), true);

    foreach ($vectors['cases'] as $case) {
        yield $case['name'] => [$case['type'], $case['old'], $case['new'], $case['expect']];
    }
});

it('decides each card field the way the component does', function (string $type, mixed $old, mixed $new, string $expect) {
    expect(DiffEngine::decide($type, $old, $new))->toBe($expect);
})->with('fireberry diff vectors');
