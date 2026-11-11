<?php

use Illuminate\Contracts\Http\Kernel;
use Illuminate\Foundation\Http\Middleware\InvokeDeferredCallbacks;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Route;

it('runs deferred callbacks after the response, first among the global middleware', function () {
    expect(app(Kernel::class)->getGlobalMiddleware()[0])->toBe(InvokeDeferredCallbacks::class);

    $ran = [];
    $ranBeforeResponse = null;
    Route::get('/__test/deferred-callbacks', function () use (&$ran, &$ranBeforeResponse) {
        defer(function () use (&$ran) {
            $ran[] = 'deferred';
        });
        $ranBeforeResponse = $ran;

        return response()->json(['ok' => true]);
    });

    $this->getJson('/__test/deferred-callbacks')->assertOk()->assertExactJson(['ok' => true]);

    expect($ranBeforeResponse)->toBe([])
        ->and($ran)->toBe(['deferred']);
});

it('reports a deferred callback that throws without breaking the response or the callbacks after it', function () {
    Exceptions::fake();
    $ran = [];
    Route::get('/__test/deferred-callbacks/throwing', function () use (&$ran) {
        defer(function () use (&$ran) {
            $ran[] = 'throwing';

            throw new RuntimeException('A deferred callback failed.');
        });
        defer(function () use (&$ran) {
            $ran[] = 'next';
        });

        return response()->json(['ok' => true]);
    });

    $this->getJson('/__test/deferred-callbacks/throwing')->assertOk()->assertExactJson(['ok' => true]);

    expect($ran)->toBe(['throwing', 'next']);
    Exceptions::assertReported(fn (RuntimeException $error) => $error->getMessage() === 'A deferred callback failed.');
});
