<?php

use Tests\Helpers\ProdReadonlyHarness;

/*
 * infra/prod-readonly: decode.py refuses output that looks like it identifies
 * a person, and run.sh deletes its task's log stream on every exit and never
 * prints the output, against a fake `aws` (tests/fixtures/fake-aws-prod-readonly.py).
 * Every personal value here is fake.
 */

/** One emitted section as the prelude prints it, split into chunks of $size bytes. */
function readonlyFrx(string $section, mixed $data, int $size = 9000): array
{
    $chunks = str_split(json_encode($data, JSON_UNESCAPED_SLASHES), $size);

    return array_map(fn ($chunk, $index) => "FRX|{$section}|{$index}|".count($chunks).'|'.base64_encode($chunk), $chunks, array_keys($chunks));
}

const READONLY_CLEAN = ['forms' => 12, 'release' => '3f9a1c2b7e8d4f6a9b0c1d2e3f4a5b6c7d8e9f01', 'at' => '2026-12-03T09:23:05+00:00', 'share' => 0.123456789, 'bytes' => 1234567890];

dataset('personal values', [
    'email' => ['person@example.invalid', 'an email address'],
    'mobile' => ['050-000-0000', 'an Israeli phone number'],
    'mobile, no dashes' => ['0500000000', 'an Israeli phone number'],
    'international' => ['+972 50 000 0000', 'an Israeli phone number'],
    'international landline' => ['+972-3-000-0000', 'an Israeli phone number'],
    'id' => ['000000018', 'a nine-digit id'],
]);

it('decodes clean aggregates, hashes and large or fractional numbers included', function () {
    $harness = new ProdReadonlyHarness([]);
    $process = $harness->decode([...readonlyFrx('meta', READONLY_CLEAN), 'FRXT|meta|0.12', 'FRXDONE']);

    expect($process->getExitCode())->toBe(0)
        ->and(json_decode(file_get_contents($harness->dir.'/out/result.json'), true)['meta'])->toBe(READONLY_CLEAN);
});

it('refuses to write result.json and names only the line', function (string $value, string $kind) {
    $harness = new ProdReadonlyHarness([]);
    file_put_contents($harness->dir.'/out/result.json', '{"stale":true}');
    $process = $harness->decode(['booting', ...readonlyFrx('meta', ['n' => 3]), ...readonlyFrx('users', [['contact' => $value]]), 'FRXDONE']);

    $said = $process->getOutput().$process->getErrorOutput();
    expect($process->getExitCode())->toBe(3)
        ->and(file_exists($harness->dir.'/out/result.json'))->toBeFalse()
        ->and($said)->toContain("line 3: {$kind}")
        ->and($said)->not->toContain($value)
        ->and($said)->not->toContain(base64_encode(json_encode([['contact' => $value]])));
})->with('personal values');

it('finds a value split across two chunks, and in a plain error line', function () {
    $harness = new ProdReadonlyHarness([]);
    $split = readonlyFrx('users', ['contact' => 'person@example.invalid'], 18);
    expect(count($split))->toBeGreaterThan(1);

    $process = $harness->decode(['FRXT|x|1', ...$split, 'PHP Warning: mail to person@example.invalid failed', 'FRXDONE']);

    expect($process->getExitCode())->toBe(3)
        ->and($process->getErrorOutput())->toContain('line 2: an email address')
        ->and($process->getErrorOutput())->toContain('line '.(2 + count($split)).': an email address')
        ->and($process->getErrorOutput())->not->toContain('person@');
});

it('checks a log without writing anything with --check', function () {
    $harness = new ProdReadonlyHarness([]);
    expect($harness->decode([...readonlyFrx('meta', ['n' => 3]), 'FRXDONE'], '--check', $harness->dir.'/out/run.log')->getExitCode())->toBe(0)
        ->and($harness->decode(readonlyFrx('u', ['id' => '000000018']), '--check', $harness->dir.'/out/run.log')->getExitCode())->toBe(3)
        ->and(file_exists($harness->dir.'/out/result.json'))->toBeFalse();
});

it('collects the log, prints only counts and deletes the stream after a clean run', function () {
    $lines = ['PHP Notice: something', ...readonlyFrx('meta', ['forms' => 12]), 'FRXT|meta|0.1', 'FRXDONE'];
    $harness = new ProdReadonlyHarness(['lines' => $lines, 'stop_after_polls' => 1]);
    $process = $harness->run();

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($harness->state()['streams'])->toBe([])
        ->and($harness->ops())->toContain('logs delete-log-stream')
        ->and(json_decode(file_get_contents($harness->dir.'/out/result.json'), true)['meta'])->toBe(['forms' => 12])
        ->and(file_get_contents($harness->dir.'/out/run.log'))->toBe(implode("\n", $lines)."\n")
        ->and($process->getErrorOutput())->toContain('log: 4 lines, 1 FRX chunks, 1 other lines, FRXDONE yes')
        ->and($process->getErrorOutput())->not->toContain('PHP Notice');
});

it('deletes the stream and run.log, and writes no result, when the output identifies a person', function () {
    $harness = new ProdReadonlyHarness(['lines' => [...readonlyFrx('users', [['phone' => '+972 50 000 0000']]), 'FRXDONE'], 'stop_after_polls' => 0]);
    $process = $harness->run();

    expect($process->getExitCode())->toBe(3)
        ->and($harness->state()['streams'])->toBe([])
        ->and(file_exists($harness->dir.'/out/result.json'))->toBeFalse()
        ->and(file_exists($harness->dir.'/out/run.log'))->toBeFalse()
        ->and($process->getOutput().$process->getErrorOutput())->not->toContain('000 0000');
});

it('stops the task, collects the log and deletes the stream when the wait times out', function () {
    $harness = new ProdReadonlyHarness(['lines' => ['still working'], 'stop_after_polls' => null]);
    $process = $harness->run(['FORMY_READONLY_WAIT_SECONDS' => '0']);

    expect($process->getExitCode())->toBe(1)
        ->and($harness->state()['stopped'] ?? false)->toBeTrue()
        ->and($harness->state()['streams'])->toBe([])
        ->and(file_get_contents($harness->dir.'/out/run.log'))->toBe("still working\n")
        ->and($process->getErrorOutput())->not->toContain('still working');
});

it('removes a collected run.log on an early exit when it identifies a person', function () {
    $harness = new ProdReadonlyHarness(['lines' => ['contact person@example.invalid'], 'stop_after_polls' => null]);
    $process = $harness->run(['FORMY_READONLY_WAIT_SECONDS' => '0']);

    expect($process->getExitCode())->toBe(1)
        ->and($harness->state()['streams'])->toBe([])
        ->and(file_exists($harness->dir.'/out/run.log'))->toBeFalse()
        ->and($process->getErrorOutput())->not->toContain('person@');
});

it('fails loudly, naming the stream, when it cannot delete it', function () {
    $harness = new ProdReadonlyHarness(['lines' => [...readonlyFrx('meta', ['n' => 1]), 'FRXDONE'], 'stop_after_polls' => 0, 'fail' => ['delete-log-stream']]);
    $process = $harness->run();

    expect($process->getExitCode())->toBe(4)
        ->and($harness->state()['streams'])->toBe(['adhoc-research/api/0123456789abcdef0123456789abcdef'])
        ->and($process->getErrorOutput())->toContain('could not delete log stream /ecs/formy/api adhoc-research/api/0123456789abcdef0123456789abcdef');
});

it('has nothing to delete when the task printed nothing', function () {
    $harness = new ProdReadonlyHarness(['lines' => null, 'stop_after_polls' => null]);
    $process = $harness->run(['FORMY_READONLY_WAIT_SECONDS' => '0']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('no log stream to delete');
});

it('refuses to run without the fake aws, and a run that skips the check reaches only the tripwire', function () {
    $harness = new ProdReadonlyHarness(['lines' => [...readonlyFrx('meta', ['n' => 1]), 'FRXDONE'], 'stop_after_polls' => 0]);
    unlink($harness->dir.'/bin/aws');

    expect(fn () => $harness->run())->toThrow(RuntimeException::class, 'the fake aws is missing')
        ->and($harness->tripwire())->toBe('');

    $process = $harness->runWithoutFakeCheck();

    expect($process->getExitCode())->toBe(97)
        ->and($harness->tripwire())->toBe("ecs describe-services|/dev/null|/dev/null|http://127.0.0.1:9|true|unset\n")
        ->and($harness->ops())->toBe([])
        ->and(file_exists($harness->dir.'/out/run.log'))->toBeFalse();
});

dataset('personal keys', [
    'email' => [['email' => 'x'], 'email'],
    'phone' => [['phone' => 'x'], 'phone'],
    'name' => [['name' => 'x'], 'name'],
    'first name' => [['first_name' => 'x'], 'first_name'],
    'last name, camel case' => [['lastName' => 'x'], 'last_name'],
    'full name' => [['full_name' => 'x'], 'full_name'],
    'user id' => [['user_id' => 7], 'user_id'],
    'user id, camel case' => [['userId' => 7], 'user_id'],
    'ip' => [['ip' => 'x'], 'ip'],
    'address' => [['address' => 'x'], 'address'],
    'domain' => [['domain' => 'x'], 'domain'],
    'ends in _email' => [['owner_email' => 'x'], '*_email'],
    'ends in _phone' => [['contact_phone' => 'x'], '*_phone'],
    'ends in _ip' => [['last_ip' => 'x'], '*_ip'],
    'nested in a list' => [['rows' => [['n' => 1], ['user_id' => 4]]], 'user_id'],
]);

it('refuses a section with a key named like personal data, naming only the line and the rule', function (array $data, string $rule) {
    $harness = new ProdReadonlyHarness([]);
    $process = $harness->decode([...readonlyFrx('meta', ['n' => 3]), ...readonlyFrx('users', $data), 'FRXDONE']);

    expect($process->getExitCode())->toBe(3)
        ->and(file_exists($harness->dir.'/out/result.json'))->toBeFalse()
        ->and($process->getErrorOutput())->toContain("line 2: a personal field name ({$rule})")
        ->and($process->getErrorOutput())->not->toContain('line 1:');
})->with('personal keys');

it('refuses the identity that started this: a numeric user id and an email domain', function () {
    $harness = new ProdReadonlyHarness([]);
    $lines = [...readonlyFrx('client', ['user_id' => 4242, 'domain' => 'example.invalid', 'calls' => 50]), 'FRXDONE'];

    expect($harness->decode($lines, '--check', $harness->dir.'/out/run.log')->getExitCode())->toBe(3);
    $process = $harness->decode($lines);
    expect($process->getExitCode())->toBe(3)
        ->and($process->getErrorOutput())->toContain('line 1: a personal field name (user_id)')
        ->and($process->getErrorOutput())->toContain('line 1: a personal field name (domain)')
        ->and($process->getErrorOutput())->not->toContain('4242')
        ->and($process->getErrorOutput())->not->toContain('example.invalid');
});

it('accepts a key the snippet declared an aggregate in that section only, and still scans its values', function () {
    $harness = new ProdReadonlyHarness([]);
    $declared = ['FRXAGG|forms_usage|phone', ...readonlyFrx('forms_usage', ['feature_adoption' => ['phone' => ['forms' => 3]]]), 'FRXDONE'];
    expect($harness->decode($declared)->getExitCode())->toBe(0)
        ->and(json_decode(file_get_contents($harness->dir.'/out/result.json'), true)['forms_usage']['feature_adoption']['phone'])->toBe(['forms' => 3]);

    $elsewhere = ['FRXAGG|forms_usage|phone', ...readonlyFrx('users', ['phone' => 3]), 'FRXDONE'];
    expect($harness->decode($elsewhere)->getExitCode())->toBe(3);

    $value = ['FRXAGG|users|phone', ...readonlyFrx('users', ['phone' => '050-000-0000']), 'FRXDONE'];
    $process = $harness->decode($value);
    expect($process->getExitCode())->toBe(3)
        ->and($process->getErrorOutput())->toContain('line 2: an Israeli phone number')
        ->and($process->getErrorOutput())->not->toContain('personal field name');
});

it('accepts growth-overview\'s browser_journeys and forms_usage sections with the declarations the snippet makes', function () {
    $harness = new ProdReadonlyHarness([]);
    preg_match_all("/^declare_aggregate\\('([a-z_]+)', ((?:'[A-Za-z_]+'(?:, )?)+)\\);$/m", file_get_contents(ProdReadonlyHarness::repo('infra/prod-readonly/snippets/growth-overview.php')), $calls, PREG_SET_ORDER);
    $declarations = [];
    foreach ($calls as [, $section, $keys]) {
        foreach (explode(', ', $keys) as $key) {
            $declarations[] = "FRXAGG|{$section}|".trim($key, "'");
        }
    }
    // The shape artisan_json('formy:browser-journeys') returns: the report's
    // source.name is a fixed label, not a person.
    $journeys = ['exit' => 0, 'args' => ['--row-limit' => '100000'], 'result' => [
        'source' => ['name' => 'local_audit_records', 'high_water_id' => 812, 'row_limit' => 100000],
        'window' => ['from' => '2026-11-26T00:00:00+00:00', 'to_exclusive' => '2026-12-03T00:00:00+00:00'],
    ]];
    $usage = ['feature_adoption' => ['phone' => ['forms' => 3, 'workspaces' => 2]]];
    $sections = [...readonlyFrx('browser_journeys', $journeys), ...readonlyFrx('forms_usage', $usage), 'FRXDONE'];

    expect($declarations)->toContain('FRXAGG|browser_journeys|name', 'FRXAGG|forms_usage|phone')
        ->and($harness->decode([...$declarations, ...$sections])->getExitCode())->toBe(0)
        ->and(json_decode(file_get_contents($harness->dir.'/out/result.json'), true)['browser_journeys']['result']['source']['name'])->toBe('local_audit_records');

    $undeclared = $harness->decode($sections);
    expect($undeclared->getExitCode())->toBe(3)
        ->and($undeclared->getErrorOutput())->toContain('line 1: a personal field name (name)');
});

it('accepts trial-lifecycle\'s count rows with an _email category as a value, and refuses the old map shape', function () {
    $harness = new ProdReadonlyHarness([]);
    $funnel = [
        'started_by_trigger_surface' => [
            ['trigger' => 'form_published', 'surface' => 'publish', 'n' => 3],
            ['trigger' => 'offer_accepted', 'surface' => 'quota_warning_email', 'n' => 1],
        ],
        'started_by_kind_mode_month' => [['kind' => 'auto', 'mode' => 'hybrid', 'month' => '2026-12', 'n' => 3]],
        'offer_dismissed_users' => 2,
    ];
    $checkout = ['trial_account_users' => 4, 'events' => [['action' => 'checkout.open_requested', 'gate' => 'trial_midpoint_email', 'n' => 1]]];

    $process = $harness->decode([...readonlyFrx('offer_funnel', $funnel), ...readonlyFrx('trial_checkout_events', $checkout), 'FRXDONE']);
    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and(json_decode(file_get_contents($harness->dir.'/out/result.json'), true)['offer_funnel'])->toBe($funnel);

    $old = $harness->decode([...readonlyFrx('offer_funnel', ['started_by_trigger_surface' => ['offer_accepted:quota_warning_email' => 1]]), 'FRXDONE']);
    expect($old->getExitCode())->toBe(3)
        ->and($old->getErrorOutput())->toContain('line 1: a personal field name (*_email)');
});

it('declares in prelude.php the aggregates that decode.py reads', function () {
    $prelude = file_get_contents(ProdReadonlyHarness::repo('infra/prod-readonly/prelude.php'));

    expect($prelude)->toContain('function declare_aggregate(string $section, string ...$keys): void')
        ->and($prelude)->toContain('fwrite(STDOUT, "FRXAGG|{$section}|{$key}\n");');
});
