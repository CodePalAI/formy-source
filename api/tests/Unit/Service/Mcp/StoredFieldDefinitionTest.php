<?php

use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;

it('rejects explicit null and nonboolean stored disclosure flags', function (string $flag, mixed $value) {
    try {
        FieldDefinition::fromStored(['id' => 'file', 'name' => 'File', 'type' => 'url', $flag => $value]);
        $this->fail('Expected an invalid stored flag to be rejected.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidOutput);
    }
})->with([
    ['secret_input', null], ['file_upload', null],
    ['secret_input', 0], ['file_upload', 0],
    ['secret_input', 'false'], ['file_upload', 'false'],
    ['secret_input', []], ['file_upload', []],
]);

it('preserves omitted flags and actual boolean flags without coercion', function () {
    $stored = ['id' => 'file', 'name' => 'File', 'type' => 'url'];
    $missing = FieldDefinition::fromStored($stored);
    expect($missing->secret)->toBeFalse()->and($missing->uploads)->toBeFalse();
    foreach ([false, true] as $value) {
        $field = FieldDefinition::fromStored($stored + ['secret_input' => $value, 'file_upload' => $value]);
        expect($field->secret)->toBe($value)->and($field->uploads)->toBe($value);
    }
});
