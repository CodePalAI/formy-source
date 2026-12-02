<?php

use Symfony\Component\Process\Process;

/*
 * scripts/reseal-window.sh, which refuses a native entitlement re-seal (an
 * entitlement write freeze) outside its window in Israel time, and its wiring in
 * deploy-prod.yml and native-entitlement-reseal.yml. See
 * docs/development/mcp-durable-operations.mdx, "The re-seal window".
 */

function resealWindowRepo(string $path = ''): string
{
    return dirname(__DIR__, 3).($path === '' ? '' : '/'.$path);
}

function resealWindowAt(string $utc): int
{
    return (new DateTimeImmutable($utc, new DateTimeZone('UTC')))->getTimestamp();
}

function resealWindowCheck(array $env, ?string $summary = null): Process
{
    $process = new Process(['bash', resealWindowRepo('scripts/reseal-window.sh'), 'check'], null, $env + [
        'RESEAL_WINDOW_START' => '01:00',
        'RESEAL_WINDOW_END' => '05:00',
        'RESEAL_WINDOW_OVERRIDE' => 'false',
        'GITHUB_STEP_SUMMARY' => $summary ?? '',
        'PATH' => getenv('PATH'),
    ], timeout: 30);
    $process->run();

    return $process;
}

/** Whether this machine has the zone database (the Actions runners and macOS do; a bare Alpine may not). */
function resealWindowZoneKnown(): bool
{
    $probe = new Process(['date', '+%Z'], null, ['TZ' => 'Asia/Jerusalem', 'PATH' => getenv('PATH')]);
    $probe->run();

    return in_array(trim($probe->getOutput()), ['IST', 'IDT'], true);
}

/** @return array{string, string} the workflow's RESEAL_WINDOW_START and RESEAL_WINDOW_END */
function resealWindowOf(string $workflow): array
{
    expect(preg_match('/^  RESEAL_WINDOW_START: "(\d\d:\d\d)"$/m', $workflow, $start))->toBe(1)
        ->and(preg_match('/^  RESEAL_WINDOW_END: "(\d\d:\d\d)"$/m', $workflow, $end))->toBe(1);

    return [$start[1], $end[1]];
}

it('opens the window by the clock in Israel, following daylight saving', function (string $utc, int $expected, string $said) {
    $process = resealWindowCheck(['RESEAL_WINDOW_NOW' => (string) resealWindowAt($utc)]);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput())
        ->and($process->getOutput().$process->getErrorOutput())->toContain($said);
})->skip(fn () => ! resealWindowZoneKnown(), 'This machine has no Asia/Jerusalem zone data; the workflows fail closed there.')->with([
    // Israel was on IDT (UTC+3) until 2026-10-25 02:00 and is on IST (UTC+2) after.
    'IDT, 00:59' => ['2026-10-23 21:59', 1, 'It is 00:59 on Saturday in Israel (IDT, UTC+03:00)'],
    'IDT, 01:00' => ['2026-10-23 22:00', 0, 'It is 01:00 on Saturday in Israel (IDT, UTC+03:00)'],
    'IDT, 04:59' => ['2026-10-24 01:59', 0, 'It is 04:59 on Saturday in Israel (IDT, UTC+03:00)'],
    'IDT, 05:00' => ['2026-10-24 02:00', 1, 'It is 05:00 on Saturday in Israel (IDT, UTC+03:00)'],
    // The same UTC times a week later are an hour earlier in Israel.
    'IST, 23:59' => ['2026-10-30 21:59', 1, 'It is 23:59 on Friday in Israel (IST, UTC+02:00)'],
    'IST, 00:00' => ['2026-10-30 22:00', 1, 'It is 00:00 on Saturday in Israel (IST, UTC+02:00)'],
    'IST, 01:00' => ['2026-10-30 23:00', 0, 'It is 01:00 on Saturday in Israel (IST, UTC+02:00)'],
    'IST, 04:00' => ['2026-10-31 02:00', 0, 'It is 04:00 on Saturday in Israel (IST, UTC+02:00)'],
    'IST, 04:59' => ['2026-10-31 02:59', 0, 'It is 04:59 on Saturday in Israel (IST, UTC+02:00)'],
    'IST, 05:00' => ['2026-10-31 03:00', 1, 'It is 05:00 on Saturday in Israel (IST, UTC+02:00)'],
    'IST, midday' => ['2026-11-02 10:30', 1, 'It is 12:30 on Monday in Israel (IST, UTC+02:00)'],
    // The DST change itself (02:00 IDT became 01:00 IST on 2026-10-25).
    'the hour repeated at the change' => ['2026-10-24 23:30', 0, 'It is 01:30 on Sunday in Israel (IST, UTC+02:00)'],
    // Summer time starts again on 2027-03-26.
    'IDT again, 01:00' => ['2027-04-05 22:00', 0, 'It is 01:00 on Tuesday in Israel (IDT, UTC+03:00)'],
    'IDT again, 05:00' => ['2027-04-06 02:00', 1, 'It is 05:00 on Tuesday in Israel (IDT, UTC+03:00)'],
]);

it('refuses outside the window with the window, the cost and the override', function () {
    $summary = tempnam(sys_get_temp_dir(), 'reseal-window-');
    $process = resealWindowCheck([
        'RESEAL_WINDOW_NOW' => (string) resealWindowAt('2026-11-02 10:30'),
        'RESEAL_WINDOW_HINT' => 'Nothing was built or deployed.',
    ], $summary);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())
        ->toStartWith('::error title=Re-seal window::It is 12:30 on Monday in Israel (IST, UTC+02:00).')
        ->toContain('it may only start between 01:00 and 05:00 Israel time')
        ->toContain('A re-seal freezes billing and entitlement writes')
        ->toContain('asked to try again in a few minutes')
        ->toContain('run it with reseal_outside_window_override checked')
        ->toEndWith("Nothing was built or deployed.\n")
        ->and(file_get_contents($summary))
        ->toContain('**Refused: outside the re-seal window.**')
        ->toContain('docs/development/mcp-durable-operations.mdx, "The re-seal window"');
    unlink($summary);
})->skip(fn () => ! resealWindowZoneKnown(), 'This machine has no Asia/Jerusalem zone data; the workflows fail closed there.');

it('lets an override through outside the window, with a warning', function () {
    $process = resealWindowCheck([
        'RESEAL_WINDOW_NOW' => (string) resealWindowAt('2026-11-02 10:30'),
        'RESEAL_WINDOW_OVERRIDE' => 'true',
    ]);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getOutput())->toStartWith('::warning title=Re-seal window overridden::It is 12:30 on Monday in Israel')
        ->toContain('because reseal_outside_window_override is set');
})->skip(fn () => ! resealWindowZoneKnown(), 'This machine has no Asia/Jerusalem zone data; the workflows fail closed there.');

it('spans midnight when the window ends before it starts', function (string $utc, int $expected) {
    $process = resealWindowCheck([
        'RESEAL_WINDOW_START' => '23:00',
        'RESEAL_WINDOW_END' => '02:00',
        'RESEAL_WINDOW_NOW' => (string) resealWindowAt($utc),
    ]);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput());
})->skip(fn () => ! resealWindowZoneKnown(), 'This machine has no Asia/Jerusalem zone data; the workflows fail closed there.')->with([
    '22:59' => ['2026-11-02 20:59', 1],
    '23:00' => ['2026-11-02 21:00', 0],
    '01:59' => ['2026-11-02 23:59', 0],
    '02:00' => ['2026-11-03 00:00', 1],
]);

it('fails closed when the runner cannot tell the time in Israel', function () {
    // A runner without the zone database answers in UTC, whatever TZ says.
    $bin = sys_get_temp_dir().'/reseal-window-date-'.bin2hex(random_bytes(4));
    mkdir($bin);
    file_put_contents($bin.'/date', "#!/bin/sh\necho '02:00 UTC +0000 Monday'\n");
    chmod($bin.'/date', 0700);

    $refused = resealWindowCheck(['PATH' => $bin.':'.getenv('PATH'), 'RESEAL_WINDOW_NOW' => '1793584800']);
    $overridden = resealWindowCheck(['PATH' => $bin.':'.getenv('PATH'), 'RESEAL_WINDOW_NOW' => '1793584800', 'RESEAL_WINDOW_OVERRIDE' => 'true']);
    (new Process(['rm', '-rf', $bin]))->run();

    expect($refused->getExitCode())->toBe(1)
        ->and($refused->getErrorOutput())->toContain('could not tell the time in Israel')
        ->and($overridden->getExitCode())->toBe(0, $overridden->getErrorOutput());
});

it('rejects a malformed window', function (array $window) {
    $process = resealWindowCheck($window + ['RESEAL_WINDOW_NOW' => (string) resealWindowAt('2026-10-30 23:00')]);

    expect($process->getExitCode())->toBe(2)
        ->and($process->getErrorOutput())->toContain('The re-seal window is malformed');
})->with([
    'unset' => [['RESEAL_WINDOW_START' => '', 'RESEAL_WINDOW_END' => '']],
    'one digit' => [['RESEAL_WINDOW_START' => '1:00']],
    'past midnight' => [['RESEAL_WINDOW_END' => '24:00']],
    'empty' => [['RESEAL_WINDOW_START' => '03:00', 'RESEAL_WINDOW_END' => '03:00']],
]);

it('declares one window and one override in both workflows that re-seal', function () {
    $deploy = file_get_contents(resealWindowRepo('.github/workflows/deploy-prod.yml'));
    $standalone = file_get_contents(resealWindowRepo('.github/workflows/native-entitlement-reseal.yml'));

    expect(resealWindowOf($deploy))->toBe(resealWindowOf($standalone));
    foreach ([$deploy, $standalone] as $workflow) {
        expect($workflow)->toMatch('/^      reseal_outside_window_override:\n        description: "[^"\n]+"\n        type: boolean\n        required: false\n        default: false$/m');
    }
});

it('refuses an out-of-window re-seal before deploy-prod builds anything, and again before the freeze', function () {
    $workflow = file_get_contents(resealWindowRepo('.github/workflows/deploy-prod.yml'));
    $job = function (string $name) use ($workflow): string {
        $start = strpos($workflow, "\n  $name:\n");
        expect($start)->toBeInt($name);
        $rest = substr($workflow, $start + 1);

        return preg_match('/\n  [a-z][a-z0-9-]*:\n/', $rest, $next, PREG_OFFSET_CAPTURE) ? substr($rest, 0, $next[0][1]) : $rest;
    };

    // Every other job hangs off `changes`, so its failure stops the run.
    preg_match_all('/^  ([a-z][a-z0-9-]*):\n/m', substr($workflow, strpos($workflow, "\njobs:\n")), $jobs);
    $needs = [];
    foreach ($jobs[1] as $name) {
        $needs[$name] = preg_match('/^    needs: (.+)$/m', $job($name), $line)
            ? array_map('trim', explode(',', trim($line[1], '[] ')))
            : [];
    }
    $reachesChanges = function (string $name) use (&$reachesChanges, $needs): bool {
        foreach ($needs[$name] as $need) {
            if ($need === 'changes' || $reachesChanges($need)) {
                return true;
            }
        }

        return false;
    };
    expect($needs['changes'])->toBe([])
        ->and(count($needs))->toBeGreaterThan(10);
    foreach (array_diff($jobs[1], ['changes']) as $name) {
        expect($reachesChanges($name))->toBeTrue($name);
    }

    // The first step after the checkout, only for a manual re-seal. Actions
    // are pinned to a commit SHA (FORMY-SEC-3); which one doesn't matter here.
    $changes = preg_replace('/(uses: actions\/checkout)@[0-9a-f]{40} # v[0-9.]+/', '$1@<pinned>', $job('changes'));
    expect($changes)->toContain(<<<'YAML'
      - uses: actions/checkout@<pinned>
        with:
          fetch-depth: 0
          filter: blob:none
          sparse-checkout: scripts

      # A re-seal freezes billing and entitlement writes. Refuse one outside
      # its window before cloud CI and the image builds spend anything; the
      # terraform job asks again right before the freeze. Pushes never
      # re-seal, so they skip this.
      - name: Refuse a re-seal outside its window
        if: github.event_name == 'workflow_dispatch' && inputs.reseal
        env:
          RESEAL_WINDOW_OVERRIDE: ${{ inputs.reseal_outside_window_override && 'true' || 'false' }}
YAML)
        ->toContain('run: bash scripts/reseal-window.sh check')
        ->and(strpos($changes, 'Refuse a re-seal outside its window'))->toBeLessThan(strpos($changes, '- name: Find the commit production runs'));

    // Right before the freeze: a refusal leaves will_freeze unset, so
    // reseal-recover knows nothing was frozen.
    $terraform = $job('terraform');
    expect($terraform)
        ->toContain("RESEAL_WINDOW_OVERRIDE: \${{ github.event_name == 'workflow_dispatch' && inputs.reseal_outside_window_override && 'true' || 'false' }}")
        ->toContain('bash ../../scripts/reseal-window.sh check; then')
        ->toMatch('/^            3:true\)\n              refuse_outside_window\n              echo "will_freeze=true" >> "\$GITHUB_OUTPUT"$/m')
        ->toMatch('/^            unknown:true\)\n              refuse_outside_window\n              echo "will_freeze=true" >> "\$GITHUB_OUTPUT"$/m')
        ->and(substr_count($terraform, 'echo "will_freeze=true"'))->toBe(2)
        ->and(strpos($terraform, 'refuse_outside_window() {'))->toBeLessThan(strpos($terraform, '- name: freeze entitlement writes for the re-seal'))
        ->and($job('reseal-recover'))->toContain('if [ "$GATE_REPORTED" = "true" ] && [ "$WILL_FREEZE" != "true" ]; then');
});

it('refuses an out-of-window freeze in the standalone re-seal, after it finds the state stale', function () {
    $workflow = file_get_contents(resealWindowRepo('.github/workflows/native-entitlement-reseal.yml'));

    expect($workflow)
        ->toContain("RESEAL_WINDOW_OVERRIDE: \${{ inputs.reseal_outside_window_override && 'true' || 'false' }}")
        ->toMatch('/^            3\)\n(?:              #[^\n]*\n)+              if ! RESEAL_WINDOW_HINT="[^"\n]+" \\\\\n                bash \.\.\/\.\.\/scripts\/reseal-window\.sh check; then\n                exit 1\n              fi\n              echo "stale=true" >> "\$GITHUB_OUTPUT"$/m')
        ->and(substr_count($workflow, 'echo "stale=true"'))->toBe(1)
        ->and(strpos($workflow, 'scripts/reseal-window.sh check'))->toBeLessThan(strpos($workflow, '- name: freeze entitlement writes'))
        // A refusal leaves `stale` unset: the recovery job lifts nothing.
        ->and($workflow)->toContain('if [ "$REPORTED" = "true" ] && [ "$STALE" != "true" ]; then');
});
