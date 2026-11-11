<?php

use App\Service\CashCow\CashCowDates;
use App\Service\CashCow\CashCowObjectLiteral;
use Carbon\CarbonImmutable;

describe('CashCowObjectLiteral', function () {
    it('quotes bare keys without touching string contents', function () {
        $parsed = CashCowObjectLiteral::parse('{app:8,account_token:"XX-a:b,c==",perms:"info,orders:x", device:"desktop"}');

        expect($parsed)->toBe([
            'app' => 8,
            'account_token' => 'XX-a:b,c==',
            'perms' => 'info,orders:x',
            'device' => 'desktop',
        ]);
    });

    it('reads single-quoted strings, escaped quotes and trailing commas', function () {
        $parsed = CashCowObjectLiteral::parse("{credits:500,price:100,type:'credits',note:'it\\'s \"fine\"',}");

        expect($parsed)->toBe([
            'credits' => 500,
            'price' => 100,
            'type' => 'credits',
            'note' => 'it\'s "fine"',
        ]);
    });

    it('keeps booleans, nulls and nested values', function () {
        expect(CashCowObjectLiteral::parse('{a:true,b:null,c:{d:[1,2,"x"]}}'))
            ->toBe(['a' => true, 'b' => null, 'c' => ['d' => [1, 2, 'x']]]);
    });

    it('passes strict JSON straight through', function () {
        expect(CashCowObjectLiteral::parse('{"Id":2282,"FirstName":"דנה"}'))->toBe(['Id' => 2282, 'FirstName' => 'דנה']);
    });

    it('refuses what is not an object', function (string $text) {
        expect(CashCowObjectLiteral::parse($text))->toBeNull();
    })->with([
        'empty' => [''],
        'array' => ['[1,2]'],
        'unterminated string' => ['{a:"open}'],
        'bare word value' => ['{a:hello}'],
    ]);
});

describe('CashCowDates', function () {
    it('reads .NET ticks both ways', function () {
        $readings = CashCowDates::fromTicks('635434038010761498');

        // The example in CashCow's documentation.
        expect($readings['utc']->format('Y-m-d H:i:s'))->toBe('2014-08-12 01:30:01')
            ->and($readings['israel']->format('Y-m-d H:i:s'))->toBe('2014-08-11 22:30:01');
    });

    it('round-trips ticks', function () {
        $moment = CarbonImmutable::parse('2026-10-16 12:34:56', 'UTC');

        expect(CashCowDates::fromTicks(CashCowDates::toTicks($moment))['utc']->equalTo($moment))->toBeTrue();
    });

    it('refuses things that are not ticks', function (string $value) {
        expect(CashCowDates::fromTicks($value))->toBeNull();
    })->with(['', 'abc', '123', '-635434038010761498', '1.5e18']);

    it('reads every date shape CashCow sends, in UTC', function (string $input, string $utc) {
        expect(CashCowDates::parse($input)?->format('Y-m-d H:i:s'))->toBe($utc);
    })->with([
        'AppMarket event' => ['/Date(1407966419361)/', '2014-08-13 21:46:59'],
        'escaped AppMarket event' => ['\\/Date(1407966419361)\\/', '2014-08-13 21:46:59'],
        'REST without offset (Israel time)' => ['2022-04-28T11:43:27.777', '2022-04-28 08:43:27'],
        'REST with offset' => ['2015-10-21T17:30:48.3391498+03:00', '2015-10-21 14:30:48'],
        'merchant webhook' => ['03/23/2023 13:49', '2023-03-23 11:49:00'],
    ]);

    it('returns null for anything else', function (mixed $value) {
        expect(CashCowDates::parse($value))->toBeNull();
    })->with([[null], [''], ['yesterday'], [['2020-01-01']]]);
});
