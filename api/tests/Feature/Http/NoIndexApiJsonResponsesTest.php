<?php

use App\Http\Middleware\NoIndexApiJsonResponses;
use Illuminate\Support\Facades\Route;

it('adds noindex to JSON API responses', function () {
    $this->getJson('/templates')
        ->assertOk()
        ->assertHeader('X-Robots-Tag', 'noindex');
});

it('does not add noindex to non-JSON responses', function () {
    Route::middleware(NoIndexApiJsonResponses::class)
        ->get('/__test/noindex/plain', fn () => response('plain text', 200, ['Content-Type' => 'text/plain; charset=UTF-8']));

    $this->get('/__test/noindex/plain')
        ->assertOk()
        ->assertHeaderMissing('X-Robots-Tag');
});

it('preserves an existing robots header', function () {
    Route::middleware(NoIndexApiJsonResponses::class)
        ->get('/__test/noindex/existing', fn () => response()->json(['ok' => true], 200, ['X-Robots-Tag' => 'noindex, nofollow']));

    $this->getJson('/__test/noindex/existing')
        ->assertOk()
        ->assertHeader('X-Robots-Tag', 'noindex, nofollow');
});

it('recognizes structured JSON content types', function () {
    Route::middleware(NoIndexApiJsonResponses::class)
        ->get('/__test/noindex/problem-json', fn () => response('{"ok":true}', 200, ['Content-Type' => 'application/problem+json']));

    $this->get('/__test/noindex/problem-json')
        ->assertOk()
        ->assertHeader('X-Robots-Tag', 'noindex');
});
