<?php

use App\Rules\MaxJsonBytes;

it('accepts an array within the serialized byte limit', function () {
    $failures = [];

    (new MaxJsonBytes(20))->validate('context', ['ok' => true], function (string $message) use (&$failures) {
        $failures[] = $message;
    });

    expect($failures)->toBe([]);
});

it('rejects an array above the serialized byte limit', function () {
    $failures = [];

    (new MaxJsonBytes(10))->validate('context', ['value' => 'too long'], function (string $message) use (&$failures) {
        $failures[] = $message;
    });

    expect($failures)->toHaveCount(1);
});

it('fails closed when an array cannot be encoded as json', function () {
    $failures = [];

    (new MaxJsonBytes(100))->validate('context', ["\xB1\x31"], function (string $message) use (&$failures) {
        $failures[] = $message;
    });

    expect($failures)->toHaveCount(1);
});
