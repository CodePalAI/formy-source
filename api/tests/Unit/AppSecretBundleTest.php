<?php

use Symfony\Component\Process\Process;

/*
 * formy/prod/app: the single JSON secret that replaces the per-value secrets.
 * The tool tests drive scripts/secrets/app_secret.py against a fake `aws`
 * (tests/fixtures/fake-aws-secretsmanager.py) and assert, besides behaviour,
 * that no secret value ever reaches stdout, stderr or a command line.
 */

function appSecretRepo(string $path = ''): string
{
    return dirname(__DIR__, 3).($path === '' ? '' : '/'.$path);
}

function appSecretKeyMap(): array
{
    return json_decode(file_get_contents(appSecretRepo('infra/terraform/app-secret-keys.json')), true, flags: JSON_THROW_ON_ERROR);
}

function appSecretValue(string $key): string
{
    return match ($key) {
        // Exercise JSON escaping and non-ASCII through the bundle round trip.
        'TELEGRAM_BOT_TOKEN' => 'tg-"quoted"\\back✓שלום-'.$key,
        default => 'sv-'.strtolower($key).'-9f3c',
    };
}

final class AppSecretHarness
{
    public string $dir;

    public function __construct(array $legacy)
    {
        $this->dir = sys_get_temp_dir().'/formy-app-secret-test-'.bin2hex(random_bytes(6));
        mkdir($this->dir.'/bin', 0700, true);
        copy(appSecretRepo('api/tests/fixtures/fake-aws-secretsmanager.py'), $this->dir.'/bin/aws');
        chmod($this->dir.'/bin/aws', 0700);
        touch($this->dir.'/log');

        $secrets = ['formy/prod/app' => ['versions' => new stdClass()]];
        foreach (appSecretKeyMap() as $key => $name) {
            $secrets[$name] = match ($legacy[$key] ?? 'value') {
                'value' => ['versions' => ['v-'.$key => ['string' => appSecretValue($key), 'stages' => ['AWSCURRENT']]]],
                'empty-string' => ['versions' => ['v-'.$key => ['string' => '', 'stages' => ['AWSCURRENT']]]],
                'none' => ['versions' => new stdClass()],
                'deleted' => ['versions' => ['v-'.$key => ['string' => appSecretValue($key), 'stages' => ['AWSCURRENT']]], 'deleted' => true],
            };
        }
        $this->save(['secrets' => $secrets]);
    }

    public function state(): array
    {
        return json_decode(file_get_contents($this->dir.'/state.json'), true, flags: JSON_THROW_ON_ERROR);
    }

    public function save(array $state): void
    {
        foreach ($state['secrets'] as &$secret) {
            // An empty PHP array would encode as a JSON list, not an object.
            $secret['versions'] = (object) $secret['versions'];
        }
        unset($secret);
        file_put_contents($this->dir.'/state.json', json_encode($state, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    }

    public function setLegacy(string $key, string $value): void
    {
        $state = $this->state();
        $name = appSecretKeyMap()[$key];
        foreach ($state['secrets'][$name]['versions'] as &$version) {
            $version['stages'] = [];
        }
        unset($version);
        $state['secrets'][$name]['versions']['v-rotated-'.$key] = ['string' => $value, 'stages' => ['AWSCURRENT']];
        $this->save($state);
    }

    /** @return array<string, string> */
    public function bundle(string $stage = 'AWSCURRENT'): array
    {
        foreach ($this->state()['secrets']['formy/prod/app']['versions'] as $version) {
            if (in_array($stage, $version['stages'], true)) {
                return json_decode($version['string'], true, flags: JSON_THROW_ON_ERROR);
            }
        }

        return [];
    }

    public function run(array $args, ?string $stdin = null, array $env = []): Process
    {
        $process = new Process(
            ['python3', appSecretRepo('scripts/secrets/app_secret.py'), ...$args],
            appSecretRepo(),
            [
                'PATH' => $this->dir.'/bin:'.getenv('PATH'),
                'FAKE_AWS_STATE' => $this->dir.'/state.json',
                'FAKE_AWS_LOG' => $this->dir.'/log',
                'PYTHONDONTWRITEBYTECODE' => '1',
                'GITHUB_ACTIONS' => 'false',
                ...$env,
            ],
            $stdin,
            60,
        );
        $process->run();

        return $process;
    }

    /** Everything a value could leak through: both streams of every run and every aws argv. */
    public function assertNoValueLeaked(Process ...$processes): void
    {
        $surfaces = file_get_contents($this->dir.'/log');
        foreach ($processes as $process) {
            $surfaces .= $process->getOutput().$process->getErrorOutput();
        }
        foreach (array_keys(appSecretKeyMap()) as $key) {
            expect($surfaces)->not->toContain(appSecretValue($key));
        }
        expect($surfaces)->not->toContain('sv-')->not->toContain('שלום');
    }

    public function __destruct()
    {
        (new Process(['rm', '-rf', $this->dir]))->run();
    }
}

it('dry-runs a migration without writing, then copies every per-value secret into the bundle', function () {
    $harness = new AppSecretHarness([
        'GOOGLE_PICKER_API_KEY' => 'none',
        'UNSPLASH_SECRET_KEY' => 'deleted',
    ]);

    $dry = $harness->run(['migrate']);
    expect($dry->getExitCode())->toBe(0)
        // Every mapped key but the two set up above without a value to copy.
        ->and($dry->getOutput())->toContain((count(appSecretKeyMap()) - 2).' to copy, 0 to update.')
        ->toContain('Dry run.')
        ->toMatch('/GOOGLE_PICKER_API_KEY\s+\S+\s+no value/')
        ->toMatch('/UNSPLASH_SECRET_KEY\s+\S+\s+unavailable \(scheduled for deletion\)/')
        ->and($harness->bundle())->toBe([]);

    $apply = $harness->run(['migrate', '--apply']);
    expect($apply->getExitCode())->toBe(0)->and($apply->getOutput())->toContain('Wrote formy/prod/app');

    $bundle = $harness->bundle();
    $expected = [];
    foreach (array_keys(appSecretKeyMap()) as $key) {
        if (! in_array($key, ['GOOGLE_PICKER_API_KEY', 'UNSPLASH_SECRET_KEY'], true)) {
            $expected[$key] = appSecretValue($key);
        }
    }
    ksort($expected);
    ksort($bundle);
    expect($bundle)->toBe($expected);

    $state = $harness->state();
    $versions = $state['secrets']['formy/prod/app']['versions'];
    expect($versions)->toHaveCount(1)
        ->and(array_values($versions)[0]['stages'])->toBe(['AWSCURRENT']);
    foreach ($state['value_files'] as $file) {
        expect(file_exists($file))->toBeFalse()->and(file_exists(dirname($file)))->toBeFalse();
    }

    $verify = $harness->run(['verify']);
    expect($verify->getExitCode())->toBe(0)
        ->and($verify->getOutput())->toMatch('/APP_KEY\s+match/')
        ->toContain('OK: every per-value secret that has a value matches the bundle.');

    $again = $harness->run(['migrate', '--apply']);
    expect($again->getOutput())->toContain('Nothing to write.')
        ->and($harness->state()['secrets']['formy/prod/app']['versions'])->toHaveCount(1);

    $harness->assertNoValueLeaked($dry, $apply, $verify, $again);
});

it('flags a rotated per-value secret, carries the rotation over, and rolls the bundle back', function () {
    $harness = new AppSecretHarness([]);
    $harness->run(['migrate', '--apply']);
    $harness->setLegacy('PADDLE_API_KEY', appSecretValue('OPEN_AI_API_KEY'));

    $verify = $harness->run(['verify']);
    expect($verify->getExitCode())->toBe(1)
        ->and($verify->getOutput())->toMatch('/PADDLE_API_KEY\s+DIFFERS/')
        ->and($verify->getErrorOutput())->toContain('1 key(s) differ');

    $update = $harness->run(['migrate', '--apply']);
    expect($update->getOutput())->toContain('0 to copy, 1 to update.')
        ->and($harness->bundle()['PADDLE_API_KEY'])->toBe(appSecretValue('OPEN_AI_API_KEY'))
        ->and($harness->bundle('AWSPREVIOUS')['PADDLE_API_KEY'])->toBe(appSecretValue('PADDLE_API_KEY'));

    $dryRollback = $harness->run(['rollback']);
    expect($dryRollback->getOutput())->toContain('Dry run.')
        ->and($harness->bundle()['PADDLE_API_KEY'])->toBe(appSecretValue('OPEN_AI_API_KEY'));

    $rollback = $harness->run(['rollback', '--yes']);
    expect($rollback->getExitCode())->toBe(0)
        ->and($harness->bundle()['PADDLE_API_KEY'])->toBe(appSecretValue('PADDLE_API_KEY'));

    $harness->assertNoValueLeaked($verify, $update, $dryRollback, $rollback);
});

it('refuses to promote when another writer moved the bundle mid-run', function () {
    $harness = new AppSecretHarness([]);
    $harness->run(['migrate', '--apply']);
    $harness->setLegacy('JWT_SECRET', appSecretValue('APP_KEY'));

    $raced = $harness->run(['migrate', '--apply'], env: ['FAKE_AWS_RACE' => '1']);

    expect($raced->getExitCode())->toBe(1)
        ->and($raced->getErrorOutput())->toContain('changed while this ran. Nothing was promoted')
        ->and($harness->bundle())->toBe(['RIVAL' => 'x']);
    $harness->assertNoValueLeaked($raced);
});

it('guards a deploy on every planned key being present and non-empty', function () {
    $harness = new AppSecretHarness(['GOOGLE_PICKER_API_KEY' => 'none', 'RE_CAPTCHA_SITE_KEY' => 'empty-string']);

    $beforeMigration = $harness->run(['check-keys', 'APP_KEY']);
    expect($beforeMigration->getExitCode())->toBe(1)
        ->and($beforeMigration->getErrorOutput())->toContain('formy/prod/app is missing APP_KEY');

    $harness->run(['migrate', '--apply']);

    $ok = $harness->run(['check-keys', 'APP_KEY', 'DB_PASSWORD', 'TELEGRAM_BOT_TOKEN']);
    expect($ok->getExitCode())->toBe(0)
        ->and($ok->getOutput())->toContain('provides all 3 keys');

    $bad = $harness->run(['check-keys', 'APP_KEY', 'GOOGLE_PICKER_API_KEY', 'RE_CAPTCHA_SITE_KEY'], env: ['GITHUB_ACTIONS' => 'true']);
    expect($bad->getExitCode())->toBe(1)
        ->and($bad->getErrorOutput())->toContain('::error::formy/prod/app is missing GOOGLE_PICKER_API_KEY.')
        ->toContain('::error::formy/prod/app has an empty value for RE_CAPTCHA_SITE_KEY.');

    $state = $harness->state();
    unset($state['secrets']['formy/prod/app']);
    $harness->save($state);
    $noBundle = $harness->run(['check-keys', 'APP_KEY']);
    expect($noBundle->getExitCode())->toBe(1)
        ->and($noBundle->getErrorOutput())->toContain('formy/prod/app does not exist yet');

    $harness->assertNoValueLeaked($beforeMigration, $ok, $bad, $noBundle);
});

it('sets and unsets single keys from stdin without the value touching a command line', function () {
    $harness = new AppSecretHarness([]);
    $harness->run(['migrate', '--apply']);
    $newValue = 'sv-new-telegram-value-77';

    $blocked = $harness->run(['set', 'TELEGRAM_BOT_TOKEN'], $newValue."\n");
    expect($blocked->getExitCode())->toBe(1)
        ->and($blocked->getErrorOutput())->toContain('formy/prod/telegram-bot-token still exists')
        ->and($harness->bundle()['TELEGRAM_BOT_TOKEN'])->toBe(appSecretValue('TELEGRAM_BOT_TOKEN'));

    $forced = $harness->run(['set', 'TELEGRAM_BOT_TOKEN', '--force'], $newValue."\n");
    expect($forced->getExitCode())->toBe(0)
        ->and($forced->getOutput())->toContain('TELEGRAM_BOT_TOKEN updated')
        ->and($harness->bundle()['TELEGRAM_BOT_TOKEN'])->toBe($newValue);

    $extra = $harness->run(['set', 'SOME_NEW_KEY'], 'sv-extra');
    expect($extra->getExitCode())->toBe(0)
        ->and($extra->getOutput())->toContain('not in app-secret-keys.json')
        ->and($harness->bundle()['SOME_NEW_KEY'])->toBe('sv-extra');

    $empty = $harness->run(['set', 'OTHER_KEY'], '');
    expect($empty->getExitCode())->toBe(1)
        ->and($empty->getErrorOutput())->toContain('refusing to store an empty value');

    $unsetBlocked = $harness->run(['unset', 'SOME_NEW_KEY']);
    expect($unsetBlocked->getExitCode())->toBe(1)
        ->and($unsetBlocked->getErrorOutput())->toContain('fail to start')
        ->and($harness->bundle())->toHaveKey('SOME_NEW_KEY');

    $unset = $harness->run(['unset', 'SOME_NEW_KEY', '--yes']);
    expect($unset->getExitCode())->toBe(0)
        ->and($harness->bundle())->not->toHaveKey('SOME_NEW_KEY');

    expect(file_get_contents($harness->dir.'/log'))->not->toContain($newValue)->not->toContain('sv-extra');
    $harness->assertNoValueLeaked($blocked, $forced, $extra, $empty, $unsetBlocked, $unset);
});

it('lists each bundle key once, reads every task secret it holds from the bundle, and declares none of the retired secrets', function () {
    $terraform = '';
    foreach (glob(appSecretRepo('infra/terraform/*.tf')) as $file) {
        $terraform .= file_get_contents($file);
    }
    $tasks = file_get_contents(appSecretRepo('infra/terraform/service_common.tf'))
        .file_get_contents(appSecretRepo('infra/terraform/service_client.tf'));
    $map = appSecretKeyMap();

    expect(array_unique($map))->toHaveCount(count($map));
    foreach ($map as $key => $name) {
        expect($name)->toStartWith('formy/prod/')
            ->and($terraform)->not->toMatch('/"\$\{local\.name\}\/prod\/'.preg_quote(substr($name, strlen('formy/prod/')), '/').'"/');
        if ($key !== 'UNSPLASH_SECRET_KEY') {
            expect($tasks)->toContain('valueFrom = local.app_secret.'.$key.' }');
        }
    }

    // Generated keyrings rotate as units; the PIN must never reach a task;
    // Tranzila and ses-smtp are gone.
    foreach (['mcp-credentials', 'signing-evidence', 'evidence-binding', 'legacy-blinding', 'registration-pin', 'tranzila', 'ses-smtp'] as $excluded) {
        expect(implode("\n", $map))->not->toContain($excluded);
    }
});

it('creates the bundle container only, and leaves the database password it copies impossible to regenerate', function () {
    $bundle = file_get_contents(appSecretRepo('infra/terraform/app_secret.tf'));
    expect($bundle)
        ->toContain('resource "aws_secretsmanager_secret" "app"')
        ->toContain('name                    = "${local.name}/prod/app"')
        ->toContain('recovery_window_in_days = 30')
        ->toContain('prevent_destroy = true')
        ->toContain('file("${path.module}/app-secret-keys.json")')
        ->toContain('key => "${aws_secretsmanager_secret.app.arn}:${key}::"')
        ->not->toContain('aws_secretsmanager_secret_version')
        ->not->toContain('get-secret-value');

    foreach (['service_common.tf', 'service_client.tf'] as $file) {
        expect(file_get_contents(appSecretRepo('infra/terraform/'.$file)))->not->toContain('valueFrom = aws_secretsmanager_secret.');
    }
    expect(file_get_contents(appSecretRepo('infra/terraform/service_client.tf')))->toContain('secrets     = local.client_secrets');
    expect(file_get_contents(appSecretRepo('infra/terraform/variables.tf')))->not->toContain('app_secret_bundle_enabled');
    expect(file_get_contents(appSecretRepo('infra/terraform/ecs.tf')))
        ->toContain('concat(local.api_secrets, local.client_secrets)')
        ->not->toContain('api_secrets_legacy');

    $rds = file_get_contents(appSecretRepo('infra/terraform/rds.tf'));
    expect(preg_match('/resource "random_password" "db" \{[^}]*lifecycle \{\s*prevent_destroy = true\s*\}/s', $rds))->toBe(1)
        ->and($rds)->not->toContain('aws_secretsmanager_secret');
});

it('refuses to deploy unless the bundle holds every key the plan needs', function () {
    $workflow = file_get_contents(appSecretRepo('.github/workflows/deploy-prod.yml'));

    expect($workflow)->not->toContain('app_secret_bundle_enabled')
        ->not->toContain('secretsmanager describe-secret');

    $plan = strpos($workflow, '- name: terraform plan');
    $guard = strpos($workflow, '- name: verify the formy/prod/app secret bundle holds every planned key');
    $apply = strpos($workflow, '- name: terraform apply');
    expect($plan)->toBeInt()->and($guard)->toBeGreaterThan($plan)->and($apply)->toBeGreaterThan($guard);

    $next = strpos($workflow, "\n      - name:", $guard + 1);
    $step = substr($workflow, $guard, $next - $guard);
    expect($step)
        ->not->toContain('if:')
        ->toContain('.planned_values.outputs.app_secret_required_keys.value')
        ->toContain('python3 ../../scripts/secrets/app_secret.py check-keys "${required_keys[@]}"')
        ->not->toContain('get-secret-value');
});

function appSecretRetirementGuard(array $services, array $taskDefinitions, int $servicesExit = 0): Process
{
    $workflow = file_get_contents(appSecretRepo('.github/workflows/deploy-prod.yml'));
    preg_match('/- name: verify no running task definition still reads a retired per-value secret\n        run: \|\n(.*?)(?=\n      - name:)/s', $workflow, $match);
    expect($match)->toHaveKey(1);

    $stub = <<<'BASH'
    terraform() {
        case "$*" in
            "output -raw ecs_cluster_name") echo formy-prod ;;
            "output -json service_names") echo '{"api":"formy-api","client":"formy-client","queue":"formy-queue","scheduler":"formy-scheduler"}' ;;
            *) return 99 ;;
        esac
    }
    aws() {
        case "$1 $2" in
            "ecs describe-services")
                printf '%s\n' "$TEST_SERVICES"
                return "$TEST_SERVICES_EXIT" ;;
            "ecs describe-task-definition")
                local task_definition=""
                while [ "$#" -gt 0 ]; do
                    if [ "$1" = "--task-definition" ]; then task_definition="$2"; fi
                    shift
                done
                printf 'DESCRIBED:%s\n' "$task_definition" >&2
                jq -ec --arg td "$task_definition" '.[$td]' <<<"$TEST_TASK_DEFINITIONS" ;;
            *) return 99 ;;
        esac
    }

    BASH;
    $process = new Process(['bash', '-c', $stub.preg_replace('/^ {10}/m', '', $match[1])], appSecretRepo('infra/terraform'), [
        'AWS_REGION' => 'us-east-1',
        'TEST_SERVICES' => json_encode($services),
        'TEST_SERVICES_EXIT' => (string) $servicesExit,
        'TEST_TASK_DEFINITIONS' => json_encode($taskDefinitions),
    ]);
    $process->run();

    return $process;
}

it('will not retire the per-value secrets while any deployment still reads one', function () {
    $prefix = 'arn:aws:secretsmanager:us-east-1:123456789012:secret:formy/prod/';
    $td = fn (string $family, int $revision) => 'arn:aws:ecs:us-east-1:123456789012:task-definition/formy-'.$family.':'.$revision;
    $bundled = [$prefix.'app-AbCdEf:APP_KEY::', $prefix.'app-AbCdEf:DB_PASSWORD::', $prefix.'mcp-credentials-OXCpMM:private_key::'];
    $legacy = [$prefix.'app-key-XIsmwv', $prefix.'jwt-secret-gbys1K', $prefix.'mcp-credentials-OXCpMM:private_key::'];
    $services = fn (array $deployments) => [
        'services' => array_map(fn ($taskDefinitions) => ['deployments' => array_map(fn ($arn) => ['taskDefinition' => $arn], $taskDefinitions)], $deployments),
        'failures' => [],
    ];
    $steady = ['api' => [$td('api', 10)], 'client' => [$td('client', 10)], 'queue' => [$td('queue', 10)], 'scheduler' => [$td('scheduler', 10)]];
    $definitions = [];
    foreach ($steady as [$arn]) {
        $definitions[$arn] = $bundled;
    }

    $ok = appSecretRetirementGuard($services(array_values($steady)), $definitions);
    expect($ok->getExitCode())->toBe(0)
        ->and(substr_count($ok->getErrorOutput(), 'DESCRIBED:'))->toBe(4)
        ->and($ok->getOutput())->not->toContain('::error::');

    // Mid-deployment: the previous api revision, still per-value, is ACTIVE.
    $rolling = $steady;
    $rolling['api'][] = $td('api', 9);
    $stale = appSecretRetirementGuard($services(array_values($rolling)), $definitions + [$td('api', 9) => $legacy]);
    expect($stale->getExitCode())->toBe(1)
        ->and($stale->getOutput())->toContain('::error::formy-api:9 still reads formy/prod/app-key, formy/prod/jwt-secret.')
        ->not->toContain('formy-api:10')
        ->not->toContain('mcp-credentials');

    $missing = $services(array_slice(array_values($steady), 0, 3));
    expect(appSecretRetirementGuard($missing, $definitions)->getExitCode())->toBe(1);

    $failed = $services(array_values($steady));
    $failed['failures'] = [['arn' => 'formy-api', 'reason' => 'MISSING']];
    expect(appSecretRetirementGuard($failed, $definitions)->getExitCode())->toBe(1);

    expect(appSecretRetirementGuard($services(array_values($steady)), $definitions, 255)->getExitCode())->toBe(255);

    // A task definition that cannot be described fails closed, not as clean.
    $unreadable = $definitions;
    unset($unreadable[$td('queue', 10)]);
    expect(appSecretRetirementGuard($services(array_values($steady)), $unreadable)->getExitCode())
        ->not->toBe(0)->not->toBe(127);
});
