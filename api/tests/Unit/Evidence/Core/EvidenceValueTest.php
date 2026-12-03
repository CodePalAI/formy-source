<?php

use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\EvidenceCoreException;
use App\Services\Evidence\Core\EvidenceValue;
use App\Services\Evidence\Core\JsonObject;

it('formats doubles as the shortest round-trip decimal in ECMAScript layout', function (float $input, string $expected) {
    expect(EvidenceValue::decimalString($input))->toBe($expected)
        ->and((float) $expected)->toBe($input == 0.0 ? 0.0 : $input);
})->with([
    [100.0, '100'],
    [0.1, '0.1'],
    [0.3, '0.3'],
    [0.1 + 0.2, '0.30000000000000004'],
    [3.14, '3.14'],
    [-2.5, '-2.5'],
    [1.0e21, '1e+21'],
    [1.5e21, '1.5e+21'],
    [123456789012345680000.0, '123456789012345680000'],
    [0.000001, '0.000001'],
    [0.0000001, '1e-7'],
    [1.25e-7, '1.25e-7'],
    [-0.0, '0'],
    [5e-324, '5e-324'],
    [1.7976931348623157e308, '1.7976931348623157e+308'],
    [9007199254740993.0, '9007199254740992'],
]);

it('rejects non-finite numbers', function () {
    EvidenceValue::decimalString(INF);
})->throws(EvidenceCoreException::class);

it('normalizes nested values into canonical-encodable data and keeps member order', function () {
    $normalized = EvidenceValue::normalize([
        'b' => 1.5,
        'a' => [1, 2.0, PHP_INT_MAX, (object) ['z' => true, 'y' => null]],
        'c' => JsonObject::fromArray(['n' => 0.25]),
    ]);

    expect($normalized)->toBeInstanceOf(JsonObject::class)
        ->and(array_map(fn ($entry) => $entry[0], $normalized->entries()))->toBe(['b', 'a', 'c'])
        ->and(CanonicalJson::encode($normalized))
        ->toBe('{"a":[1,"2","9223372036854775807",{"y":null,"z":true}],"b":"1.5","c":{"n":"0.25"}}');
});

it('rejects invalid UTF-8', function () {
    EvidenceValue::normalize(['x' => "\xB1\x31"]);
})->throws(EvidenceCoreException::class);
