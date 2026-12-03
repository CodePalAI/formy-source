<?php

use Symfony\Component\Process\Process;

/*
 * infra/prod-readonly: decode.py refuses output that looks like it identifies
 * a person, and run.sh deletes its task's log stream on every exit and never
 * prints the output, against a fake `aws` (tests/fixtures/fake-aws-prod-readonly.py).
 * Every personal value here is fake.
 */

function readonlyRepo(string $path): string
{
    return dirname(__DIR__, 2).'/../'.$path;
}

/** One emitted section as the prelude prints it, split into chunks of $size bytes. */
function readonlyFrx(string $section, mixed $data, int $size = 9000): array
{
    $chunks = str_split(json_encode($data, JSON_UNESCAPED_SLASHES), $size);

    return array_map(fn ($chunk, $index) => "FRX|{$section}|{$index}|".count($chunks).'|'.base64_encode($chunk), $chunks, array_keys($chunks));
}

final class ReadonlyHarness
{
    public string $dir;

    public function __construct(array $state)
    {
        $this->dir = sys_get_temp_dir().'/formy-readonly-test-'.bin2hex(random_bytes(6));
        mkdir($this->dir.'/bin', 0700, true);
        mkdir($this->dir.'/tripwire', 0700);
        mkdir($this->dir.'/out', 0700);
        if (! copy(readonlyRepo('api/tests/fixtures/fake-aws-prod-readonly.py'), $this->dir.'/bin/aws')
            || ! chmod($this->dir.'/bin/aws', 0700)) {
            throw new RuntimeException('could not install the fake aws');
        }
        // Second on PATH, ahead of any real aws: records the call and fails.
        file_put_contents($this->dir.'/tripwire/aws', "#!/bin/sh\n"
            .'printf \'%s|%s|%s|%s|%s|%s\\n\' "$1 $2" "$AWS_CONFIG_FILE" "$AWS_SHARED_CREDENTIALS_FILE" "$AWS_ENDPOINT_URL" "$AWS_EC2_METADATA_DISABLED" "${AWS_PROFILE-unset}" >> "$FAKE_AWS_TRIPWIRE"'
            ."\nexit 97\n");
        chmod($this->dir.'/tripwire/aws', 0700);
        file_put_contents($this->dir.'/log', '');
        file_put_contents($this->dir.'/snippet.php', "<?php\nemit('x', 1);\n");
        file_put_contents($this->dir.'/state.json', json_encode($state));
    }

    public function state(): array
    {
        return json_decode(file_get_contents($this->dir.'/state.json'), true);
    }

    /** @return list<string> */
    public function ops(): array
    {
        return array_map(fn ($line) => implode(' ', array_slice(json_decode($line, true), 0, 2)), array_values(array_filter(explode("\n", file_get_contents($this->dir.'/log')))));
    }

    /** Refuses to start run.sh unless the fake aws is in place. */
    public function run(array $env = []): Process
    {
        if (! is_executable($this->dir.'/bin/aws')) {
            throw new RuntimeException('the fake aws is missing; refusing to run run.sh');
        }

        return $this->start($env);
    }

    /** Only for proving that a run without the fake reaches the tripwire, never a real aws. */
    public function runWithoutFakeCheck(): Process
    {
        if (! is_executable($this->dir.'/tripwire/aws')) {
            throw new RuntimeException('the tripwire aws is missing; refusing to run run.sh');
        }

        return $this->start([]);
    }

    private function start(array $env): Process
    {
        // run.sh needs these; GitHub's and Ubicloud's ubuntu-24.04 images ship them.
        foreach (['bash', 'jq', 'python3'] as $tool) {
            if ((new Process(['sh', '-c', 'command -v "$0"', $tool]))->run() !== 0) {
                throw new RuntimeException("run.sh needs {$tool} on PATH; install it on this runner");
            }
        }
        // Any call that still reached a real aws has no credentials, no
        // profile and no reachable endpoint, so it fails closed.
        $process = new Process(['bash', readonlyRepo('infra/prod-readonly/run.sh'), $this->dir.'/snippet.php', $this->dir.'/out'], $this->dir, [
            'FORMY_READONLY_POLL_SECONDS' => '0',
            ...$env,
            'PATH' => $this->dir.'/bin:'.$this->dir.'/tripwire:'.getenv('PATH'),
            'FAKE_AWS_STATE' => $this->dir.'/state.json',
            'FAKE_AWS_LOG' => $this->dir.'/log',
            'FAKE_AWS_TRIPWIRE' => $this->dir.'/tripwire.log',
            'AWS_CONFIG_FILE' => '/dev/null',
            'AWS_SHARED_CREDENTIALS_FILE' => '/dev/null',
            'AWS_ACCESS_KEY_ID' => 'FAKEACCESSKEYID00000',
            'AWS_SECRET_ACCESS_KEY' => 'fake-secret-fake-secret-fake-secret-fake',
            'AWS_SESSION_TOKEN' => false,
            'AWS_PROFILE' => false,
            'AWS_DEFAULT_PROFILE' => false,
            'AWS_ROLE_ARN' => false,
            'AWS_WEB_IDENTITY_TOKEN_FILE' => false,
            'AWS_CONTAINER_CREDENTIALS_FULL_URI' => false,
            'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI' => false,
            'AWS_EC2_METADATA_DISABLED' => 'true',
            'AWS_ENDPOINT_URL' => 'http://127.0.0.1:9',
        ], timeout: 60);
        $process->run();

        return $process;
    }

    public function tripwire(): string
    {
        return is_file($this->dir.'/tripwire.log') ? file_get_contents($this->dir.'/tripwire.log') : '';
    }

    public function decode(array $lines, string ...$args): Process
    {
        file_put_contents($this->dir.'/out/run.log', implode("\n", $lines)."\n");
        $process = new Process(['python3', readonlyRepo('infra/prod-readonly/decode.py'), ...($args ?: [$this->dir.'/out/run.log', $this->dir.'/out/result.json'])], $this->dir, timeout: 30);
        $process->run();

        return $process;
    }

    public function __destruct()
    {
        (new Process(['rm', '-rf', $this->dir]))->run();
    }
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
    $harness = new ReadonlyHarness([]);
    $process = $harness->decode([...readonlyFrx('meta', READONLY_CLEAN), 'FRXT|meta|0.12', 'FRXDONE']);

    expect($process->getExitCode())->toBe(0)
        ->and(json_decode(file_get_contents($harness->dir.'/out/result.json'), true)['meta'])->toBe(READONLY_CLEAN);
});

it('refuses to write result.json and names only the line', function (string $value, string $kind) {
    $harness = new ReadonlyHarness([]);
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
    $harness = new ReadonlyHarness([]);
    $split = readonlyFrx('users', ['contact' => 'person@example.invalid'], 18);
    expect(count($split))->toBeGreaterThan(1);

    $process = $harness->decode(['FRXT|x|1', ...$split, 'PHP Warning: mail to person@example.invalid failed', 'FRXDONE']);

    expect($process->getExitCode())->toBe(3)
        ->and($process->getErrorOutput())->toContain('line 2: an email address')
        ->and($process->getErrorOutput())->toContain('line '.(2 + count($split)).': an email address')
        ->and($process->getErrorOutput())->not->toContain('person@');
});

it('checks a log without writing anything with --check', function () {
    $harness = new ReadonlyHarness([]);
    expect($harness->decode([...readonlyFrx('meta', ['n' => 3]), 'FRXDONE'], '--check', $harness->dir.'/out/run.log')->getExitCode())->toBe(0)
        ->and($harness->decode(readonlyFrx('u', ['id' => '000000018']), '--check', $harness->dir.'/out/run.log')->getExitCode())->toBe(3)
        ->and(file_exists($harness->dir.'/out/result.json'))->toBeFalse();
});

it('collects the log, prints only counts and deletes the stream after a clean run', function () {
    $lines = ['PHP Notice: something', ...readonlyFrx('meta', ['forms' => 12]), 'FRXT|meta|0.1', 'FRXDONE'];
    $harness = new ReadonlyHarness(['lines' => $lines, 'stop_after_polls' => 1]);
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
    $harness = new ReadonlyHarness(['lines' => [...readonlyFrx('users', [['phone' => '+972 50 000 0000']]), 'FRXDONE'], 'stop_after_polls' => 0]);
    $process = $harness->run();

    expect($process->getExitCode())->toBe(3)
        ->and($harness->state()['streams'])->toBe([])
        ->and(file_exists($harness->dir.'/out/result.json'))->toBeFalse()
        ->and(file_exists($harness->dir.'/out/run.log'))->toBeFalse()
        ->and($process->getOutput().$process->getErrorOutput())->not->toContain('000 0000');
});

it('stops the task, collects the log and deletes the stream when the wait times out', function () {
    $harness = new ReadonlyHarness(['lines' => ['still working'], 'stop_after_polls' => null]);
    $process = $harness->run(['FORMY_READONLY_WAIT_SECONDS' => '0']);

    expect($process->getExitCode())->toBe(1)
        ->and($harness->state()['stopped'] ?? false)->toBeTrue()
        ->and($harness->state()['streams'])->toBe([])
        ->and(file_get_contents($harness->dir.'/out/run.log'))->toBe("still working\n")
        ->and($process->getErrorOutput())->not->toContain('still working');
});

it('removes a collected run.log on an early exit when it identifies a person', function () {
    $harness = new ReadonlyHarness(['lines' => ['contact person@example.invalid'], 'stop_after_polls' => null]);
    $process = $harness->run(['FORMY_READONLY_WAIT_SECONDS' => '0']);

    expect($process->getExitCode())->toBe(1)
        ->and($harness->state()['streams'])->toBe([])
        ->and(file_exists($harness->dir.'/out/run.log'))->toBeFalse()
        ->and($process->getErrorOutput())->not->toContain('person@');
});

it('fails loudly, naming the stream, when it cannot delete it', function () {
    $harness = new ReadonlyHarness(['lines' => [...readonlyFrx('meta', ['n' => 1]), 'FRXDONE'], 'stop_after_polls' => 0, 'fail' => ['delete-log-stream']]);
    $process = $harness->run();

    expect($process->getExitCode())->toBe(4)
        ->and($harness->state()['streams'])->toBe(['adhoc-research/api/0123456789abcdef0123456789abcdef'])
        ->and($process->getErrorOutput())->toContain('could not delete log stream /ecs/formy/api adhoc-research/api/0123456789abcdef0123456789abcdef');
});

it('has nothing to delete when the task printed nothing', function () {
    $harness = new ReadonlyHarness(['lines' => null, 'stop_after_polls' => null]);
    $process = $harness->run(['FORMY_READONLY_WAIT_SECONDS' => '0']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('no log stream to delete');
});

it('refuses to run without the fake aws, and a run that skips the check reaches only the tripwire', function () {
    $harness = new ReadonlyHarness(['lines' => [...readonlyFrx('meta', ['n' => 1]), 'FRXDONE'], 'stop_after_polls' => 0]);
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
    $harness = new ReadonlyHarness([]);
    $process = $harness->decode([...readonlyFrx('meta', ['n' => 3]), ...readonlyFrx('users', $data), 'FRXDONE']);

    expect($process->getExitCode())->toBe(3)
        ->and(file_exists($harness->dir.'/out/result.json'))->toBeFalse()
        ->and($process->getErrorOutput())->toContain("line 2: a personal field name ({$rule})")
        ->and($process->getErrorOutput())->not->toContain('line 1:');
})->with('personal keys');

it('refuses the identity that started this: a numeric user id and an email domain', function () {
    $harness = new ReadonlyHarness([]);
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
    $harness = new ReadonlyHarness([]);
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
    $harness = new ReadonlyHarness([]);
    preg_match_all("/^declare_aggregate\\('([a-z_]+)', ((?:'[A-Za-z_]+'(?:, )?)+)\\);$/m", file_get_contents(readonlyRepo('infra/prod-readonly/snippets/growth-overview.php')), $calls, PREG_SET_ORDER);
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

it('declares in prelude.php the aggregates that decode.py reads', function () {
    $prelude = file_get_contents(readonlyRepo('infra/prod-readonly/prelude.php'));

    expect($prelude)->toContain('function declare_aggregate(string $section, string ...$keys): void')
        ->and($prelude)->toContain('fwrite(STDOUT, "FRXAGG|{$section}|{$key}\n");');
});
