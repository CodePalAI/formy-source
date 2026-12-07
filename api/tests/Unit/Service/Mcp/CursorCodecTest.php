<?php

use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CursorBinding;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\CursorPosition;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Encryption\Encrypter;
use Tests\Helpers\McpSafeFixtures as F;

beforeEach(function () {
    $this->cursorNow = 1775131200;
    $this->cursorSecret = str_repeat('k', 32);
    $this->cursorCodec = new CursorCodec($this->cursorSecret, fn () => $this->cursorNow);
    $this->cursorQuery = F::query();
    unset($this->cursorQuery->cursor);
    $this->cursorBinding = new CursorBinding('submissions.query', 1, str_repeat('a', 64), $this->cursorQuery, F::selection());
    $this->cursorPosition = new CursorPosition(123, [(object) ['kind' => 'text', 'value' => 'PRIVATE_VALUE_CANARY']]);
});

it('encrypts a stable bounded position without exposing ordered respondent values', function () {
    $token = $this->cursorCodec->encode($this->cursorBinding, $this->cursorPosition);
    expect($token)->toStartWith('v1.')
        ->and(strlen($token))->toBeLessThanOrEqual(4096)
        ->and(base64_decode(substr($token, 3), true))->not->toContain('PRIVATE_VALUE_CANARY', '"row_id"');
    $position = $this->cursorCodec->decode($token, $this->cursorBinding);
    expect($position->rowId)->toBe(123)->and($position->keys)->toEqual($this->cursorPosition->keys);
    expect($this->cursorCodec->encode($this->cursorBinding, $this->cursorPosition))->not->toBe($token);
});

it('preserves missing null and empty sort keys as distinct encrypted positions', function () {
    $position = new CursorPosition(123, [
        (object) ['kind' => 'missing'], (object) ['kind' => 'null'], (object) ['kind' => 'text', 'value' => ''],
    ]);
    $token = $this->cursorCodec->encode($this->cursorBinding, $position);
    expect($this->cursorCodec->decode($token, $this->cursorBinding)->keys)->toEqual($position->keys);
    $largeKeys = array_fill(0, 3, (object) ['kind' => 'text', 'value' => str_repeat("\x01", 80)]);
    $token = $this->cursorCodec->encode($this->cursorBinding, new CursorPosition(123, $largeKeys));
    expect(strlen($token))->toBeLessThanOrEqual(4096)
        ->and($this->cursorCodec->decode($token, $this->cursorBinding)->keys)->toEqual($largeKeys);
});
it('binds query identity independent of object key order but not list order or omitted/null values', function () {
    $query = (object) array_reverse(get_object_vars($this->cursorQuery), true);
    $same = new CursorBinding('submissions.query', 1, str_repeat('a', 64), $query, F::selection());
    expect($same->fingerprint)->toBe($this->cursorBinding->fingerprint);
    $query->fields = array_reverse($query->fields);
    $changed = new CursorBinding('submissions.query', 1, str_repeat('a', 64), $query, F::selection());
    expect($changed->fingerprint)->not->toBe($same->fingerprint);
    $one = new CursorBinding('forms.list', 1, str_repeat('a', 64), (object) []);
    $two = new CursorBinding('forms.list', 1, str_repeat('a', 64), (object) ['folder' => null]);
    expect($one->fingerprint)->not->toBe($two->fingerprint);
});

it('invalidates cursors for every query or authority boundary change', function ($change) {
    $token = $this->cursorCodec->encode($this->cursorBinding, $this->cursorPosition);
    $id = 'submissions.query';
    $version = 1;
    $authority = str_repeat('a', 64);
    $selection = F::selection();
    $query = clone $this->cursorQuery;
    match ($change) {
        'operation' => $id = 'submissions.analytics',
        'version' => $version = 2,
        'authority' => $authority = str_repeat('b', 64),
        'workspace' => $selection = F::selection(workspace: 13),
        'form' => $selection = F::selection(form: 43),
        'revision' => $selection = F::selection(revision: 8),
        'fields' => $selection = F::selection(['name']),
        'sensitivity' => $selection = F::selection(sensitive: ['name'], allowSensitive: true),
        'create-grant' => $selection = F::selection(mayAdd: true),
        'status' => $query->status = 'partial',
        'page-size' => $query->limit = 11,
        'selected-output' => $query->fields = ['name'],
        'order' => $query->order = [(object) ['field_id' => 'amount', 'direction' => 'desc']],
        'filters' => $query->filters = [(object) ['field_id' => 'name', 'operator' => 'is_null']],
    };
    $changed = new CursorBinding($id, $version, $authority, $query, $selection);
    try {
        $this->cursorCodec->decode($token, $changed);
        $this->fail('Expected a binding error.');
    } catch (ContractViolation $error) {
        expect($error->errorCode)->toBe(ErrorCode::InvalidCursor);
    }
})->with(['operation', 'version', 'authority', 'workspace', 'form', 'revision', 'fields', 'sensitivity', 'create-grant', 'status', 'page-size', 'selected-output', 'order', 'filters']);

it('expires exactly on the TTL boundary and refuses a future-issued token', function () {
    $token = $this->cursorCodec->encode($this->cursorBinding, $this->cursorPosition, 30);
    $this->cursorNow += 29;
    expect($this->cursorCodec->decode($token, $this->cursorBinding)->rowId)->toBe(123);
    $this->cursorNow++;
    try {
        $this->cursorCodec->decode($token, $this->cursorBinding);
        $this->fail('Expected expiry.');
    } catch (ContractViolation $error) {
        expect($error->errorCode)->toBe(ErrorCode::ExpiredCursor);
    }
    $this->cursorNow -= 31;
    expect(fn () => $this->cursorCodec->decode($token, $this->cursorBinding))->toThrow(ContractViolation::class);
});

it('rejects tampering, truncation, foreign keys, alternate encodings and oversized tokens', function () {
    $token = $this->cursorCodec->encode($this->cursorBinding, $this->cursorPosition);
    foreach ([
        '', 'v2.'.substr($token, 3), $token.' ', $token."\n", $token.'=',
        substr($token, 0, -4), 'v1.'.str_repeat('A', 4097), 'v1.@@@@',
        'v1.'.base64_encode('{}'), 'v1.'.base64_encode('[]'), 'v1.'.base64_encode('not-json'),
    ] as $invalid) {
        expect(fn () => $this->cursorCodec->decode($invalid, $this->cursorBinding))->toThrow(ContractViolation::class);
    }
    for ($i = 4; $i < strlen($token); $i += 17) {
        $tampered = $token;
        $tampered[$i] = $tampered[$i] === 'A' ? 'B' : 'A';
        expect(fn () => $this->cursorCodec->decode($tampered, $this->cursorBinding))->toThrow(ContractViolation::class);
    }
    $other = new CursorCodec(str_repeat('z', 32), fn () => $this->cursorNow);
    expect(fn () => $other->decode($token, $this->cursorBinding))->toThrow(ContractViolation::class);
});

it('validates even authenticated cursor payloads without unserializing or accepting unknown keys', function ($case) {
    $payload = (object) [
        'version' => 1, 'binding' => $this->cursorBinding->fingerprint,
        'issued_at' => $this->cursorNow, 'expires_at' => $this->cursorNow + 30,
        'position' => $this->cursorPosition->toObject(),
    ];
    match ($case) {
        'version' => $payload->version = 2,
        'future' => $payload->issued_at += 1,
        'ttl' => $payload->expires_at += CursorCodec::MAX_TTL_SECONDS,
        'reversed' => $payload->expires_at = $payload->issued_at,
        'unknown' => $payload->secret = 'SECRET_CANARY',
        'position-list' => $payload->position = [],
        'keys-object' => $payload->position->keys = (object) [],
        'unsafe-id' => $payload->position->row_id = 0,
        'raw-value' => $payload->position->keys = ['SECRET_CANARY'],
        'noncanonical' => null,
    };
    $plaintext = $case === 'noncanonical' ? json_encode($payload) : JsonValue::canonical($payload);
    $encrypter = new Encrypter(hash_hkdf('sha256', $this->cursorSecret, 32, 'formy-mcp-cursor-v1'), 'aes-256-gcm');
    $token = 'v1.'.$encrypter->encryptString($plaintext);
    expect(fn () => $this->cursorCodec->decode($token, $this->cursorBinding))->toThrow(ContractViolation::class);
})->with(['version', 'future', 'ttl', 'reversed', 'unknown', 'position-list', 'keys-object', 'unsafe-id', 'raw-value', 'noncanonical']);

it('requires injected bounded key, clock, TTL, query and position contracts', function () {
    expect(fn () => new CursorCodec('weak', fn () => 1))->toThrow(InvalidArgumentException::class);
    foreach ([0, 901] as $ttl) {
        expect(fn () => $this->cursorCodec->encode($this->cursorBinding, $this->cursorPosition, $ttl))->toThrow(InvalidArgumentException::class);
    }
    foreach ([0, '1775131200', 4102444800] as $now) {
        $codec = new CursorCodec(str_repeat('k', 32), fn () => $now);
        expect(fn () => $codec->encode($this->cursorBinding, $this->cursorPosition))->toThrow(InvalidArgumentException::class);
    }
    expect(fn () => new CursorBinding('submissions.query', 1, 'not-a-fingerprint', $this->cursorQuery))->toThrow(ContractViolation::class);
    expect(fn () => new CursorBinding('submissions.query', 1, str_repeat('a', 64), F::query()))->toThrow(ContractViolation::class);
    expect(fn () => new CursorPosition(1, array_fill(0, 4, (object) ['kind' => 'null'])))->toThrow(ContractViolation::class);
    expect(fn () => new CursorPosition(1, [(object) ['kind' => 'text', 'value' => str_repeat('x', 257)]]))->toThrow(ContractViolation::class);
});

it('rejects mutations of unauthenticated encryption wrapper fields instead of accepting token aliases', function ($case) {
    $token = $this->cursorCodec->encode($this->cursorBinding, $this->cursorPosition);
    $wrapper = json_decode(base64_decode(substr($token, 3), true), false, 4, JSON_THROW_ON_ERROR);
    match ($case) {
        'unknown' => $wrapper->secret = 'SECRET_CANARY',
        'mac' => $wrapper->mac = 'ignored-by-GCM-but-not-by-contract',
        'tag-padding' => $wrapper->tag .= '=',
        'iv-padding' => $wrapper->iv .= '=',
        'value-padding' => $wrapper->value .= '=',
        'reorder' => $wrapper = (object) array_reverse(get_object_vars($wrapper), true),
        'whitespace' => null,
    };
    $json = json_encode($wrapper, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if ($case === 'whitespace') {
        $json .= ' ';
    }
    $tampered = 'v1.'.base64_encode($json);
    expect(fn () => $this->cursorCodec->decode($tampered, $this->cursorBinding))->toThrow(ContractViolation::class);
})->with(['unknown', 'mac', 'tag-padding', 'iv-padding', 'value-padding', 'reorder', 'whitespace']);
