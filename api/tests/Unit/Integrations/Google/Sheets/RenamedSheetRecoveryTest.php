<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use Google\Service\Sheets\Spreadsheet;
use Google\Service\Exception as GoogleServiceException;

/**
 * Ranges are addressed by tab title, so a tab renamed inside Google would
 * otherwise break an integration permanently. The recovery has to be narrow:
 * retrying a write is safe only when the range never parsed, never when the
 * write may already have landed.
 */
function recoveringManager(bool $nameMoved, array &$attempts): SpreadsheetManager
{
    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();
    $manager->shouldAllowMockingProtectedMethods();

    $manager->shouldReceive('write')->andReturnUsing(function () use (&$attempts, $manager) {
        $attempts[] = count($attempts) + 1;

        // The first write fails the way an unparseable range fails; a retry
        // only ever happens against a tab whose title has just been corrected.
        if (count($attempts) === 1) {
            throw new GoogleServiceException('Unable to parse range', 400);
        }

        return $manager;
    });

    $manager->shouldReceive('refreshSheetName')->andReturn($nameMoved);

    return $manager;
}

it('retries the submission once the renamed tab has been found again', function () {
    $attempts = [];

    recoveringManager(true, $attempts)->submit(['answer' => 'yes']);

    expect($attempts)->toHaveCount(2);
});

it('does not replay a submission when the tab was never renamed', function () {
    $attempts = [];
    $manager = recoveringManager(false, $attempts);

    // A timeout or a quota error leaves the title untouched, and the row may
    // well have been written — replaying it would duplicate the response.
    expect(fn () => $manager->submit(['answer' => 'yes']))
        ->toThrow(\Exception::class, 'Unable to parse range');

    expect($attempts)->toHaveCount(1);
});

it('never replays an ambiguous append merely because a tab was renamed', function () {
    foreach (['submit', 'submitRows'] as $method) {
        $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();
        $manager->shouldAllowMockingProtectedMethods();
        $manager->shouldNotReceive('refreshSheetName');
        $manager->shouldReceive($method === 'submit' ? 'write' : 'writeRows')
            ->once()
            ->andThrow(new GoogleServiceException('Backend error after append', 503));

        expect(fn () => $manager->$method(['answer' => 'yes'], 'R-1'))
            ->toThrow(GoogleServiceException::class, 'Backend error after append');
    }
});

/**
 * The gid is the only thing about a tab that survives being renamed, so the
 * recovery is only worth anything if it really resolves through it.
 */
function managerPointedAt(?int $sheetId, string $storedName): SpreadsheetManager
{
    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();
    $manager->shouldAllowMockingProtectedMethods();
    $manager->shouldReceive('persist')->andReturnNull();

    $manager->shouldReceive('get')->andReturn(new Spreadsheet([
        'sheets' => [
            ['properties' => ['sheetId' => 0, 'title' => 'Sheet1']],
            ['properties' => ['sheetId' => 8080, 'title' => 'הרשמה לאירוע']],
        ],
    ]));

    $data = new SpreadsheetData(
        spreadsheet_id: 'sheet-file-id',
        sheet_id: $sheetId,
        sheet_name: $storedName,
    );

    $property = new ReflectionProperty(SpreadsheetManager::class, 'data');
    $property->setValue($manager, $data);

    return $manager;
}

function refreshedName(SpreadsheetManager $manager): array
{
    $method = new ReflectionMethod(SpreadsheetManager::class, 'refreshSheetName');
    $moved = $method->invoke($manager);

    $property = new ReflectionProperty(SpreadsheetManager::class, 'data');

    return [$moved, $property->getValue($manager)->sheet_name];
}

it('re-reads a renamed tab through its gid', function () {
    [$moved, $name] = refreshedName(managerPointedAt(8080, 'הרשמה'));

    expect($moved)->toBeTrue()
        ->and($name)->toBe('הרשמה לאירוע');
});

it('reports no move when the tab still has the title we stored', function () {
    [$moved, $name] = refreshedName(managerPointedAt(8080, 'הרשמה לאירוע'));

    expect($moved)->toBeFalse()
        ->and($name)->toBe('הרשמה לאירוע');
});

it('resolves the first tab by gid rather than by position', function () {
    // gid 0 is falsy in every language this value passes through, and it is
    // also the tab a "just take the first one" fallback would pick by accident
    // — so it has to be shown resolving on purpose.
    [$moved, $name] = refreshedName(managerPointedAt(0, 'Sheet1 (old)'));

    expect($moved)->toBeTrue()
        ->and($name)->toBe('Sheet1');
});

it('leaves the original failure alone when the tab is gone', function () {
    // A deleted tab must not fall back to a surviving one: that would move the
    // form into another form's columns.
    [$moved, $name] = refreshedName(managerPointedAt(9999, 'הרשמה'));

    expect($moved)->toBeFalse()
        ->and($name)->toBe('הרשמה');
});

it('reports no move for a row that never recorded a tab', function () {
    [$moved] = refreshedName(managerPointedAt(null, ''));

    expect($moved)->toBeFalse();
});
