<?php

use Symfony\Component\Process\Process;

/*
 * scripts/native-entitlement-seal.sh against a fake `aws`
 * (tests/fixtures/fake-aws-ecs.py), plus the wiring in deploy-prod.yml and
 * native-entitlement-reseal.yml that relies on it. See
 * docs/development/mcp-durable-operations.mdx, "Re-sealing after a
 * configuration change".
 */

function sealRepo(string $path = ''): string
{
    return dirname(__DIR__, 3).($path === '' ? '' : '/'.$path);
}

final class SealHarness
{
    public string $dir;

    public function __construct(array $state = [])
    {
        $this->dir = sys_get_temp_dir().'/formy-seal-test-'.bin2hex(random_bytes(6));
        mkdir($this->dir.'/bin', 0700, true);
        copy(sealRepo('api/tests/fixtures/fake-aws-ecs.py'), $this->dir.'/bin/aws');
        chmod($this->dir.'/bin/aws', 0700);
        file_put_contents($this->dir.'/log', '');
        $this->write($state + ['tasks' => [], 'desired' => [], 'fail' => []]);
    }

    public function write(array $state): void
    {
        file_put_contents($this->dir.'/state.json', json_encode($state));
    }

    public function state(): array
    {
        return json_decode(file_get_contents($this->dir.'/state.json'), true);
    }

    /** @return list<list<string>> */
    public function calls(): array
    {
        return array_map(fn ($line) => json_decode($line, true), array_filter(explode("\n", file_get_contents($this->dir.'/log'))));
    }

    public function run(array $args, array $env = []): Process
    {
        $process = new Process(['bash', sealRepo('scripts/native-entitlement-seal.sh'), ...$args], $this->dir, $env + [
            'PATH' => $this->dir.'/bin:'.getenv('PATH'),
            'FAKE_AWS_STATE' => $this->dir.'/state.json',
            'FAKE_AWS_LOG' => $this->dir.'/log',
            'CLUSTER' => 'formy',
            'SUBNETS' => '["subnet-a","subnet-b"]',
            'SECURITY_GROUP' => 'sg-1',
            'POLL_SECONDS' => '0',
            'RETRY_SECONDS' => '0',
        ], timeout: 60);
        $process->run();

        return $process;
    }

    public function __destruct()
    {
        (new Process(['rm', '-rf', $this->dir]))->run();
    }
}

const SEAL_RULE_PREFIX = 'arn:aws:elasticloadbalancing:us-east-1:111111111111:listener-rule/app/formy-alb/abc/443/';
const SEAL_MAINTENANCE_TAG = ['Key' => 'formy:purpose', 'Value' => 'reseal-maintenance'];

/** The HTTPS listener's rules as the fake keeps them, optionally with the maintenance rule up. */
function sealRules(bool $maintenance = false, array $extra = []): array
{
    $rules = [
        SEAL_RULE_PREFIX.'www' => ['priority' => '50', 'tags' => [['Key' => 'Name', 'Value' => 'formy-www']]],
        SEAL_RULE_PREFIX.'api' => ['priority' => '100', 'tags' => []],
    ];
    if ($maintenance) {
        $rules[SEAL_RULE_PREFIX.'maintenance'] = ['priority' => '90', 'tags' => [SEAL_MAINTENANCE_TAG]];
    }

    return $rules + $extra;
}

function sealMaintenanceRules(SealHarness $harness): array
{
    return array_filter($harness->state()['rules'], fn ($rule) => in_array(SEAL_MAINTENANCE_TAG, $rule['tags'] ?? [], true));
}

/** @return list<string> */
function sealOps(SealHarness $harness): array
{
    return array_map(fn ($call) => $call[1], $harness->calls());
}

const SEAL_GENERATION_VARIABLE = 'FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION';

/** A container environment with the authority generation set, or unset (null). */
function sealEnvironment(?string $generation = null): array
{
    $environment = [['name' => 'APP_ENV', 'value' => 'production'], ['name' => 'FORMY_EVIDENCE_ENABLED', 'value' => 'false']];
    if ($generation !== null) {
        // Between the others, so a copy must change it where it stands.
        array_splice($environment, 1, 0, [['name' => SEAL_GENERATION_VARIABLE, 'value' => $generation]]);
    }

    return $environment;
}

function sealQueueContainer(?string $generation = null): array
{
    return [
        'name' => 'queue',
        'image' => '123456789012.dkr.ecr.us-east-1.amazonaws.com/formy-api:abc123',
        'essential' => true,
        'command' => ['php', 'artisan', 'queue:work'],
        'stopTimeout' => 120,
        'environment' => sealEnvironment($generation),
        'secrets' => [['name' => 'APP_KEY', 'valueFrom' => 'arn:aws:secretsmanager:us-east-1:1:secret:formy/prod/app-AbCdEf:APP_KEY::']],
        'mountPoints' => [['sourceVolume' => 'mcp-artifacts', 'containerPath' => '/usr/share/nginx/html/storage/mcp-private']],
        'logConfiguration' => ['logDriver' => 'awslogs', 'options' => [
            'awslogs-group' => '/ecs/formy/queue', 'awslogs-region' => 'us-east-1', 'awslogs-stream-prefix' => 'queue',
        ]],
    ];
}

const SEAL_SERVICES = ['formy-api' => 'api', 'formy-queue' => 'queue', 'formy-scheduler' => 'scheduler', 'formy-queue-documents' => 'queue-documents'];

/** A task definition as describe-task-definition prints it, read-only keys and all. */
function sealLiveTaskDefinition(string $family, string $container, ?string $generation): array
{
    return [
        'taskDefinitionArn' => "arn:aws:ecs:us-east-1:111111111111:task-definition/{$family}:41",
        'family' => $family,
        'revision' => 41,
        'status' => 'ACTIVE',
        'requiresAttributes' => [['name' => 'com.amazonaws.ecs.capability.logging-driver.awslogs']],
        'compatibilities' => ['EC2', 'FARGATE'],
        'registeredAt' => '2026-11-12T01:02:03.000Z',
        'registeredBy' => 'arn:aws:sts::111111111111:assumed-role/formy-deploy/GitHubActions',
        'networkMode' => 'awsvpc',
        'requiresCompatibilities' => ['FARGATE'],
        'cpu' => '1024',
        'memory' => '2048',
        'executionRoleArn' => 'arn:aws:iam::1:role/formy-task-exec',
        'taskRoleArn' => 'arn:aws:iam::1:role/formy-task-app',
        'runtimePlatform' => ['operatingSystemFamily' => 'LINUX', 'cpuArchitecture' => 'ARM64'],
        'volumes' => [['name' => 'mcp-artifacts', 'efsVolumeConfiguration' => ['fileSystemId' => 'fs-1', 'transitEncryption' => 'ENABLED']]],
        'placementConstraints' => [],
        'containerDefinitions' => [['name' => $container] + sealQueueContainer($generation)],
    ];
}

/**
 * formy-api, formy-queue, formy-scheduler and formy-queue-documents as the
 * fake keeps them, each on its own task definition with the authority
 * generation given for it (unset when not given, which is 0).
 */
function sealFleet(array $generations = []): array
{
    $state = ['services' => [], 'task_definitions' => [], 'task_definition_tags' => []];
    foreach (SEAL_SERVICES as $service => $container) {
        $definition = sealLiveTaskDefinition($service, $container, $generations[$service] ?? null);
        $state['services'][$service] = ['taskDefinition' => $definition['taskDefinitionArn']];
        $state['task_definitions'][$definition['taskDefinitionArn']] = $definition;
        $state['task_definition_tags'][$definition['taskDefinitionArn']] = [['key' => 'Project', 'value' => 'formy']];
    }

    return $state;
}

/** Every service on generation 1. */
function sealActivated(): array
{
    return array_fill_keys(array_keys(SEAL_SERVICES), '1');
}

function sealPlan(?array $container = null, bool $known = true): array
{
    $after = [
        'family' => 'formy-queue', 'cpu' => '1024', 'memory' => '2048',
        'execution_role_arn' => 'arn:aws:iam::1:role/formy-task-exec',
        'task_role_arn' => 'arn:aws:iam::1:role/formy-task-app',
        'runtime_platform' => [['operating_system_family' => 'LINUX', 'cpu_architecture' => 'ARM64']],
    ];
    if ($known) {
        $after['container_definitions'] = json_encode([$container ?? sealQueueContainer()]);
    }

    return ['resource_changes' => [
        ['address' => 'aws_ecs_task_definition.api', 'change' => ['after' => ['family' => 'formy-api']]],
        ['address' => 'aws_ecs_task_definition.queue', 'change' => ['after' => $after]],
    ]];
}

it('builds a read-only gate task from the planned queue configuration', function () {
    $harness = new SealHarness();
    file_put_contents($harness->dir.'/plan.json', json_encode(sealPlan()));

    $process = $harness->run(['gate-definition', 'plan', $harness->dir.'/plan.json']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput());
    $gate = json_decode($process->getOutput(), true);
    $container = $gate['containerDefinitions'][0];
    expect($gate)->toMatchArray([
        'family' => 'formy-native-entitlement-gate', 'networkMode' => 'awsvpc', 'requiresCompatibilities' => ['FARGATE'],
        'cpu' => '1024', 'memory' => '2048',
        'executionRoleArn' => 'arn:aws:iam::1:role/formy-task-exec', 'taskRoleArn' => 'arn:aws:iam::1:role/formy-task-app',
        'runtimePlatform' => ['operatingSystemFamily' => 'LINUX', 'cpuArchitecture' => 'ARM64'],
    ])
        // This release's image, environment and secrets are the question.
        ->and($container['image'])->toBe(sealQueueContainer()['image'])
        ->and($container['environment'])->toBe(sealQueueContainer()['environment'])
        ->and($container['secrets'])->toBe(sealQueueContainer()['secrets'])
        // The image entrypoint would migrate; the gate must only read.
        ->and($container['entryPoint'])->toBe(['php', '-d', 'memory_limit=1G', 'artisan'])
        ->and($container['command'])->toBe(['native-entitlements:check', '--deploy-gate', '--no-interaction'])
        ->and($container)->not->toHaveKey('mountPoints')
        ->and($container['logConfiguration']['options']['awslogs-stream-prefix'])->toBe('native-entitlement-gate')
        ->and($container['logConfiguration']['options']['awslogs-group'])->toBe('/ecs/formy/queue');
});

it('refuses to build a gate from a queue definition Terraform cannot know before apply', function () {
    $harness = new SealHarness();
    file_put_contents($harness->dir.'/plan.json', json_encode(sealPlan(known: false)));

    $process = $harness->run(['gate-definition', 'plan', $harness->dir.'/plan.json']);

    expect($process->getExitCode())->toBe(4)
        ->and($process->getErrorOutput())->toContain('not fully known');
});

it('builds the same gate from a live task definition', function () {
    $harness = new SealHarness(['live_task_definition' => [
        'family' => 'formy-queue', 'cpu' => '1024', 'memory' => '2048',
        'executionRoleArn' => 'arn:aws:iam::1:role/formy-task-exec', 'taskRoleArn' => 'arn:aws:iam::1:role/formy-task-app',
        'containerDefinitions' => [sealQueueContainer()],
    ]]);

    $process = $harness->run(['gate-definition', 'live', 'arn:aws:ecs:us-east-1:1:task-definition/formy-queue:41']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput());
    $gate = json_decode($process->getOutput(), true);
    expect($gate['containerDefinitions'][0]['command'])->toBe(['native-entitlements:check', '--deploy-gate', '--no-interaction'])
        ->and($gate)->not->toHaveKey('runtimePlatform');
});

it('reports the gate as current, stale or unknown and always deletes its task definition', function (int $containerExit, int $expected) {
    $harness = new SealHarness(['exit_code' => $containerExit] + sealFleet());
    file_put_contents($harness->dir.'/plan.json', json_encode(sealPlan()));
    file_put_contents($harness->dir.'/gate.json', $harness->run(['gate-definition', 'plan', $harness->dir.'/plan.json'])->getOutput());

    $process = $harness->run(['check', $harness->dir.'/gate.json']);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput());
    $state = $harness->state();
    expect($state['runs'])->toHaveCount(1)
        ->and($state['runs'][0]['started_by'])->toBe('native-entitlement-gate')
        ->and($state['runs'][0]['overrides'])->toBeNull()
        ->and($state['runs'][0]['network']['awsvpcConfiguration'])->toBe([
            'subnets' => ['subnet-a', 'subnet-b'], 'securityGroups' => ['sg-1'], 'assignPublicIp' => 'DISABLED',
        ]);
    $ops = array_map(fn ($call) => $call[1], $harness->calls());
    expect($ops)->toContain('deregister-task-definition')->toContain('delete-task-definitions');
})->with([
    'matches' => [0, 0],
    'would be stale' => [3, 3],
    'failed to tell' => [1, 1],
    'crashed' => [137, 1],
]);

it('lets a release through only on the authority generation production runs', function (?string $release, array $live, int $expected) {
    $harness = new SealHarness(sealFleet($live));
    file_put_contents($harness->dir.'/plan.json', json_encode(sealPlan(sealQueueContainer($release))));
    file_put_contents($harness->dir.'/gate.json', $harness->run(['gate-definition', 'plan', $harness->dir.'/plan.json'])->getOutput());

    $process = $harness->run(['check', $harness->dir.'/gate.json']);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput());
    if ($expected === 0) {
        expect(sealOps($harness))->toContain('register-task-definition')->toContain('run-task')
            ->and($process->getErrorOutput())->toContain('as production does');

        return;
    }
    // Stopped before the gate task: nothing registered, run or left behind.
    expect(sealOps($harness))->not->toContain('register-task-definition')->not->toContain('run-task')
        ->and($process->getErrorOutput())->toContain('authority generation')
        ->toContain('docs/development/mcp-generation-one-activation.mdx');
})->with([
    'unset in both' => [null, [], 0],
    'an explicit 0 where production has none' => ['0', [], 0],
    'activated, and committed' => ['1', sealActivated(), 0],
    'a release that would activate' => ['1', [], 5],
    'a release that would undo an activation' => ['0', sealActivated(), 5],
    'a release that predates the activation' => [null, sealActivated(), 5],
    'a switch left half done' => ['1', ['formy-api' => '1', 'formy-queue' => '1', 'formy-scheduler' => '1'], 5],
    'a value that is neither' => ['2', [], 5],
]);

it('names every service that runs another authority generation', function () {
    $harness = new SealHarness(sealFleet(['formy-queue-documents' => '1']));
    file_put_contents($harness->dir.'/plan.json', json_encode(sealPlan()));
    file_put_contents($harness->dir.'/gate.json', $harness->run(['gate-definition', 'plan', $harness->dir.'/plan.json'])->getOutput());

    $process = $harness->run(['check', $harness->dir.'/gate.json']);

    expect($process->getExitCode())->toBe(5)
        ->and($process->getErrorOutput())->toContain('formy-queue-documents runs 1 (formy-queue-documents:41)')
        ->not->toContain('formy-api runs');
});

it('cannot tell, and runs nothing, when ECS will not say which generation production runs', function (array $state) {
    $harness = new SealHarness($state);
    file_put_contents($harness->dir.'/plan.json', json_encode(sealPlan()));
    file_put_contents($harness->dir.'/gate.json', $harness->run(['gate-definition', 'plan', $harness->dir.'/plan.json'])->getOutput());

    $process = $harness->run(['check', $harness->dir.'/gate.json']);

    expect($process->getExitCode())->toBe(1)
        ->and(sealOps($harness))->not->toContain('register-task-definition')->not->toContain('run-task')
        ->and($process->getErrorOutput())->toContain('Could not tell whether the release changes the native entitlement authority generation');
})->with([
    'describe-services throttled' => [['fail' => ['describe-services' => 1]] + sealFleet()],
    'describe-task-definition throttled' => [['fail' => ['describe-task-definition' => 1]] + sealFleet()],
    'a service it cannot find' => [(function () {
        $state = sealFleet();
        unset($state['services']['formy-queue-documents']);

        return $state;
    })()],
]);

it('drains queue and scheduler, then the api, and waits for every task to really stop', function () {
    $task = fn (string $service, int $polls) => ['service' => $service, 'desired' => 'RUNNING', 'lastStatus' => 'RUNNING', 'stop_after_polls' => $polls];
    $harness = new SealHarness([
        'tasks' => [
            'arn:task/q1' => $task('formy-queue', 3),
            'arn:task/q2' => $task('formy-queue', 1),
            'arn:task/s1' => $task('formy-scheduler', 2),
            'arn:task/a1' => $task('formy-api', 4),
            'arn:task/c1' => $task('formy-client', 99),
        ],
        // A throttled poll must not read as "nothing left".
        'fail' => ['list-tasks' => 1],
    ]);

    $process = $harness->run(['drain']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain('Writers drained');
    $scaled = array_values(array_filter($harness->calls(), fn ($call) => $call[1] === 'update-service'));
    expect(array_map(fn ($call) => [$call[array_search('--service', $call) + 1], $call[array_search('--desired-count', $call) + 1]], $scaled))
        ->toBe([['formy-queue', '0'], ['formy-scheduler', '0'], ['formy-api', '0']]);
    $tasks = $harness->state()['tasks'];
    foreach (['q1', 'q2', 's1', 'a1'] as $id) {
        expect($tasks["arn:task/$id"]['lastStatus'])->toBe('STOPPED');
    }
    // The client is not a writer and keeps serving.
    expect($tasks['arn:task/c1']['lastStatus'])->toBe('RUNNING')
        ->and($harness->state()['desired'])->not->toHaveKey('formy-client');
});

it('fails the drain when writers outlive the timeout', function () {
    $harness = new SealHarness(['tasks' => [
        'arn:task/q1' => ['service' => 'formy-queue', 'desired' => 'RUNNING', 'lastStatus' => 'RUNNING', 'stop_after_polls' => 1000],
    ]]);

    $process = $harness->run(['drain'], ['DRAIN_TIMEOUT_SECONDS' => '0']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('Writers still running')->toContain('formy-queue(1)');
});

it('re-seals in maintenance from the queue task definition, then checks and retries', function (int $containerExit, int $expected) {
    $harness = new SealHarness(['exit_code' => $containerExit, 'live_task_definition' => ['containerDefinitions' => [sealQueueContainer()]]]);

    $process = $harness->run(['advance', 'arn:aws:ecs:us-east-1:1:task-definition/formy-queue:42']);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput());
    $run = $harness->state()['runs'][0];
    expect($run['task_definition'])->toBe('arn:aws:ecs:us-east-1:1:task-definition/formy-queue:42')
        ->and($run['started_by'])->toBe('native-entitlement-advance');
    [$override] = $run['overrides']['containerOverrides'];
    expect($override['name'])->toBe('queue')
        ->and(array_slice($override['command'], 0, 2))->toBe(['sh', '-c']);
    $script = $override['command'][2];
    $order = array_map(fn ($needle) => strpos($script, $needle), [
        'php artisan down', 'native-entitlements:advance --acknowledge-writer-drain', 'php artisan up',
        'native-entitlements:check', 'native-entitlements:retry-failed',
    ]);
    expect($order)->not->toContain(false)
        ->and($order)->toBe(collect($order)->sort()->values()->all());
})->with([
    'sealed' => [0, 0],
    'sealed, but the retry failed' => [4, 0],
    'failed' => [1, 1],
]);

it('waits for a re-seal task to stop before the writers come back', function () {
    $harness = new SealHarness(['tasks' => [
        'arn:task/advance' => ['started_by' => 'native-entitlement-advance', 'desired' => 'RUNNING', 'lastStatus' => 'RUNNING', 'stop_after_polls' => 2],
    ]]);

    $process = $harness->run(['restore', '2', '2', '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($harness->state()['tasks']['arn:task/advance']['lastStatus'])->toBe('STOPPED');
    $ops = array_map(fn ($call) => $call[1], $harness->calls());
    expect(array_search('stop-task', $ops))->toBeLessThan(array_search('update-service', $ops));
});

it('restores the Terraform counts api, queue, then scheduler', function () {
    $harness = new SealHarness(['fail' => ['update-service' => 2]]);

    $process = $harness->run(['restore', '2', '2', '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($harness->state()['desired'])->toBe(['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1]);
});

it('still restores, and fails loudly, when it is handed no counts', function () {
    $harness = new SealHarness();

    $process = $harness->run(['restore', '', '', '']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('Restoring the Terraform defaults')
        ->and($harness->state()['desired'])->toBe(['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1]);
});

it('puts the maintenance rule up on Formy\'s API hosts before it scales anything', function () {
    $harness = new SealHarness();

    $process = $harness->run(['drain']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput());
    $rules = sealMaintenanceRules($harness);
    expect($rules)->toHaveCount(1);
    $rule = array_values($rules)[0];
    expect($rule['priority'])->toBe('90')
        ->and($rule['listener'])->toEndWith('listener/app/formy-alb/abc/443')
        // Only Formy's hosts: CodePal's share this listener.
        ->and($rule['conditions'])->toBe([
            ['Field' => 'host-header', 'HostHeaderConfig' => ['Values' => ['formy.co.il', 'www.formy.co.il']]],
            ['Field' => 'path-pattern', 'PathPatternConfig' => ['Values' => ['/api/*']]],
        ])
        ->and($rule['tags'])->toBe([SEAL_MAINTENANCE_TAG])
        ->and($rule['actions'])->toHaveCount(1);
    $response = $rule['actions'][0]['FixedResponseConfig'];
    expect($rule['actions'][0]['Type'])->toBe('fixed-response')
        ->and($response['StatusCode'])->toBe('503')
        ->and($response['ContentType'])->toBe('application/json')
        // The ALB's limit for a fixed-response body.
        ->and(strlen($response['MessageBody']))->toBeLessThanOrEqual(1024);
    $body = json_decode($response['MessageBody'], true, flags: JSON_THROW_ON_ERROR);
    expect(array_keys($body))->toBe(['code', 'retry_after', 'message'])
        ->and($body['code'])->toBe('maintenance')
        ->and($body['retry_after'])->toBe(30)
        ->and($body['message'])->toContain('Formy is being updated');

    $ops = sealOps($harness);
    expect(array_search('create-rule', $ops))->toBeLessThan(array_search('update-service', $ops))
        // The listener's other rules are left alone.
        ->and(array_diff_key($harness->state()['rules'], $rules))->toBe(sealRules());
});

it('puts the maintenance rule up once, however often the drain runs', function (array $state, int $created) {
    $harness = new SealHarness($state);

    $first = $harness->run(['drain']);
    $second = $harness->run(['drain']);

    expect($first->getExitCode())->toBe(0, $first->getErrorOutput())
        ->and($second->getExitCode())->toBe(0, $second->getErrorOutput())
        ->and($second->getErrorOutput())->toContain('The maintenance rule is up on formy-alb')
        ->and(sealMaintenanceRules($harness))->toHaveCount(1)
        ->and($harness->state()['created'] ?? [])->toHaveCount($created);
})->with([
    'from scratch' => [[], 1],
    'already up' => [['rules' => sealRules(true)], 0],
    // The create landed, but its answer never arrived: the retry finds it by its tag.
    'a create whose answer was lost' => [['lost_create_responses' => 1], 1],
    'a throttled listing' => [['fail' => ['describe-rules' => 2]], 1],
]);

it('drains nothing when the maintenance rule cannot go up', function (array $state, string $why) {
    $harness = new SealHarness($state + ['desired' => ['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1]]);

    $process = $harness->run(['drain']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('Could not put the maintenance rule up on formy-alb')->toContain($why)->toContain('Nothing was drained')
        ->and(sealOps($harness))->not->toContain('update-service')
        ->and($harness->state()['desired'])->toBe(['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1]);
})->with([
    'priority 90 taken by another rule' => [['rules' => sealRules(extra: [SEAL_RULE_PREFIX.'other' => ['priority' => '90', 'tags' => []]])], 'priority 90'],
    'ELB keeps refusing the create' => [['fail' => ['create-rule' => 10]], 'listener/app/formy-alb/abc/443'],
    'no load balancer' => [['fail' => ['describe-load-balancers' => 10]], 'no HTTPS listener found'],
]);

it('holds the maintenance rule until the API answers, then takes it down', function () {
    $harness = new SealHarness(['rules' => sealRules(true), 'healthy_after_polls' => 2]);

    $process = $harness->run(['restore', '2', '2', '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain('The maintenance rule is down on formy-alb')
        ->and($harness->state()['rules'])->toBe(sealRules())
        ->and($harness->state()['desired'])->toBe(['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1]);
    $ops = sealOps($harness);
    $health = array_keys($ops, 'describe-target-health');
    expect($health)->toHaveCount(3)
        ->and(max(array_keys($ops, 'update-service')))->toBeLessThan(min($health))
        ->and(max($health))->toBeLessThan(array_search('delete-rule', $ops));
});

it('always takes the maintenance rule down on restore', function (array $state, array $env, int $expected, bool $waited, array $counts = ['2', '2', '1']) {
    $harness = new SealHarness($state + ['rules' => sealRules(true)]);

    $process = $harness->run(['restore', ...$counts], $env);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput())
        ->and(sealMaintenanceRules($harness))->toBe([])
        ->and($harness->state()['rules'])->toBe(sealRules())
        ->and(in_array('describe-target-health', sealOps($harness), true))->toBe($waited);
})->with([
    // No point holding the calm 503 for an API that is not coming back.
    'the writers could not be restored' => [['fail' => ['update-service' => 15]], [], 1, false],
    'the API never turned healthy' => [['healthy_after_polls' => 1000], ['MAINTENANCE_HOLD_SECONDS' => '0'], 0, true],
    'ELB throttled the listing and a delete' => [['fail' => ['describe-rules' => 2, 'delete-rule' => 1]], [], 0, true],
    'a re-seal task outlived the stop timeout' => [['tasks' => [
        'arn:task/advance' => ['started_by' => 'native-entitlement-advance', 'desired' => 'RUNNING', 'lastStatus' => 'RUNNING', 'stop_after_polls' => 1000],
    ]], ['STOP_TIMEOUT_SECONDS' => '0'], 1, true],
    'counts it cannot use' => [[], [], 1, true, ['', '', '']],
]);

it('restores without a maintenance rule to take down', function () {
    $harness = new SealHarness();

    $process = $harness->run(['restore', '2', '2', '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain('No maintenance rule is up on formy-alb')
        ->and(sealOps($harness))->not->toContain('delete-rule')
        ->and($harness->state()['rules'])->toBe(sealRules());
});

it('fails loudly, with the command to run, when the maintenance rule will not come down', function () {
    $harness = new SealHarness(['rules' => sealRules(true), 'fail' => ['delete-rule' => 100]]);

    $process = $harness->run(['restore', '2', '2', '1']);

    expect($process->getExitCode())->toBe(1)
        ->and($harness->state()['desired'])->toBe(['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1])
        ->and($process->getErrorOutput())
        ->toContain('::error::The maintenance rule may still be up on formy-alb')
        ->toContain("--query \"Rules[?Priority=='90'].RuleArn\"")
        ->toContain('formy:purpose=reseal-maintenance')
        ->toContain('aws elbv2 delete-rule --rule-arn <rule-arn>');
});

it('keeps priority 90 free for the maintenance rule, after the www redirect and before the API', function () {
    $script = file_get_contents(sealRepo('scripts/native-entitlement-seal.sh'));
    expect($script)->toContain("\nMAINTENANCE_PRIORITY=90\n")
        ->toContain("\nMAINTENANCE_HOSTS='[\"formy.co.il\",\"www.formy.co.il\"]'\n")
        ->toContain("\nMAINTENANCE_PATHS='[\"/api/*\"]'\n");

    $rules = [];
    foreach (glob(sealRepo('infra/terraform/*.tf')) as $file) {
        preg_match_all('/^resource "aws_lb_listener_rule" "([^"]+)" \{\n(.*?)^\}/ms', file_get_contents($file), $matches, PREG_SET_ORDER);
        foreach ($matches as [, $name, $body]) {
            expect(preg_match('/^\s*priority\s*=\s*(\d+)\s*$/m', $body, $priority))->toBe(1, $name);
            $rules[$name] = ['priority' => (int) $priority[1], 'body' => $body];
        }
    }
    $https = array_filter($rules, fn ($rule) => str_contains($rule['body'], 'listener_arn = aws_lb_listener.https.arn'));
    $www = array_filter($https, fn ($rule) => str_contains($rule['body'], 'type = "redirect"') && str_contains($rule['body'], '"www.${var.domain_name}"'));
    $api = array_filter($https, fn ($rule) => str_contains($rule['body'], '"/api/*"'));

    expect($https)->not->toBeEmpty()
        ->and($www)->not->toBeEmpty()
        ->and($api)->not->toBeEmpty()
        ->and(array_column($https, 'priority'))->not->toContain(90)
        // www still redirects to the apex first; /api/* is answered before it is forwarded.
        ->and(max(array_column($www, 'priority')))->toBeLessThan(90)
        ->and(min(array_column($api, 'priority')))->toBeGreaterThan(90);
});

it('tells writers no drain reached from drained ones, read-only', function (array $desired, array $tasks, array $fail, int $expected, bool $maintenance = false) {
    $harness = new SealHarness(['desired' => $desired, 'tasks' => $tasks, 'fail' => $fail, 'rules' => sealRules($maintenance)]);

    $process = $harness->run(['untouched', '2', '2', '1']);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput())
        ->and($harness->state()['desired'])->toBe($desired)
        ->and($harness->state()['rules'])->toBe(sealRules($maintenance))
        ->and(array_values(array_diff(sealOps($harness), [
            'list-tasks', 'describe-services', 'describe-load-balancers', 'describe-listeners', 'describe-rules', 'describe-tags',
        ])))->toBe([]);
})->with([
    'every writer at its count, no re-seal task' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1], [], [], 0],
    'the queue drained' => [['formy-api' => 2, 'formy-queue' => 0, 'formy-scheduler' => 1], [], [], 1],
    'all three drained' => [['formy-api' => 0, 'formy-queue' => 0, 'formy-scheduler' => 0], [], [], 1],
    'restored, but a re-seal task still runs' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1],
        ['arn:task/advance' => ['started_by' => 'native-entitlement-advance', 'desired' => 'RUNNING', 'lastStatus' => 'RUNNING', 'stop_after_polls' => 1]], [], 1],
    'restored after a re-seal task that stopped' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1],
        ['arn:task/advance' => ['started_by' => 'native-entitlement-advance', 'desired' => 'STOPPED', 'lastStatus' => 'STOPPED', 'stop_after_polls' => 0]], [], 1],
    'a writer ECS does not report' => [['formy-api' => 2, 'formy-queue' => 2], [], [], 2],
    'ECS cannot list the re-seal tasks' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1], [], ['list-tasks' => 1], 2],
    'ECS cannot describe the writers' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1], [], ['describe-services' => 1], 2],
    // A runner lost between putting the rule up and scaling leaves the counts untouched.
    'every writer at its count, but the maintenance rule is up' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1], [], [], 1, true],
    'ELB cannot list the listener rules' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1], [], ['describe-rules' => 1], 2],
    'ELB cannot read the rule tags' => [['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1], [], ['describe-tags' => 1], 2],
]);

it('says loudly that the maintenance rule outlived its drain', function () {
    $harness = new SealHarness(['desired' => ['formy-api' => 2, 'formy-queue' => 2, 'formy-scheduler' => 1], 'rules' => sealRules(true)]);

    $process = $harness->run(['untouched', '2', '2', '1']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())
        ->toContain('::error::The re-seal maintenance rule is still up on formy-alb')
        ->toContain(SEAL_RULE_PREFIX.'maintenance')
        ->toContain('Restoring takes it down');
});

it('calls nothing untouched on counts it cannot use, so drained writers never pass', function (array $args) {
    $harness = new SealHarness(['desired' => ['formy-api' => 0, 'formy-queue' => 0, 'formy-scheduler' => 0]]);

    $process = $harness->run(['untouched', ...$args]);

    expect($process->getExitCode())->toBe(2)
        ->and($process->getErrorOutput())->toContain('untouched needs positive api and queue counts')
        ->and($harness->calls())->toBe([]);
})->with([
    'zeros' => [['0', '0', '0']],
    'empty' => [['', '', '']],
    'none' => [[]],
    'a scheduler of 2' => [['2', '2', '2']],
]);

const SEAL_TD = 'arn:aws:ecs:us-east-1:1:task-definition/';

/** formy-api, formy-queue and formy-scheduler as the fake keeps them, on revision $revision. */
function sealServices(int $revision = 41, array $overrides = []): array
{
    $services = [];
    foreach (['formy-api' => 'formy-api', 'formy-queue' => 'formy-queue', 'formy-scheduler' => 'formy-scheduler'] as $name => $family) {
        $services[$name] = [
            'taskDefinition' => SEAL_TD.$family.':'.$revision,
            'desiredCount' => $name === 'formy-scheduler' ? 1 : 2,
            'networkConfiguration' => ['awsvpcConfiguration' => [
                'subnets' => ['subnet-q1', 'subnet-q2'], 'securityGroups' => ['sg-queue'], 'assignPublicIp' => 'ENABLED',
            ]],
        ];
    }

    return array_replace_recursive($services, $overrides);
}

function sealScript(SealHarness $harness, int $run = 0): string
{
    [$override] = $harness->state()['runs'][$run]['overrides']['containerOverrides'];
    expect($override['name'])->toBe('queue')
        ->and(array_slice($override['command'], 0, 2))->toBe(['sh', '-c']);

    return $override['command'][2];
}

it('freezes entitlement writes from the task definition formy-queue runs, and prints it', function () {
    $harness = new SealHarness(['services' => sealServices()]);

    $process = $harness->run(['freeze', 'deploy-prod/40945268557']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getOutput())->toBe(SEAL_TD."formy-queue:41\n")
        ->and($process->getErrorOutput())->toContain('Entitlement writes frozen by deploy-prod/40945268557 for up to 120 minutes');
    [$run] = $harness->state()['runs'];
    expect($run['task_definition'])->toBe(SEAL_TD.'formy-queue:41')
        ->and($run['started_by'])->toBe('native-entitlement-freeze')
        ->and(sealScript($harness))->toBe('php artisan native-entitlements:freeze --holder=deploy-prod/40945268557 --minutes=120');
});

it('freezes from the task definition it is handed, for as long as it is told', function () {
    $harness = new SealHarness();

    $process = $harness->run(['freeze', 'reseal/7', SEAL_TD.'formy-queue:40'], ['FREEZE_MINUTES' => '90']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getOutput())->toBe(SEAL_TD."formy-queue:40\n")
        ->and(sealScript($harness))->toBe('php artisan native-entitlements:freeze --holder=reseal/7 --minutes=90')
        ->and(sealOps($harness))->not->toContain('describe-services');
});

it('fails, printing nothing to unfreeze from, when the freeze is not taken', function (array $state) {
    $harness = new SealHarness($state + ['services' => sealServices()]);

    $process = $harness->run(['freeze', 'deploy-prod/1']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getOutput())->toBe('')
        ->and($process->getErrorOutput())->toContain('::error::');
})->with([
    // Another holder's live freeze, or a freeze that could not wait out the writers in flight.
    'the command fails' => [['exit_code' => 1]],
    'the task never starts' => [['fail' => ['run-task' => 1]]],
    'ECS cannot say what formy-queue runs' => [['services' => []]],
]);

it('puts nothing but a well-formed holder in the task command, and runs nothing otherwise', function (string $command, array $args, array $env = []) {
    $harness = new SealHarness(['services' => sealServices()]);

    $process = $harness->run([$command, ...$args], $env);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('::error::')
        ->and($harness->calls())->toBe([]);
})->with([
    'a shell injection' => ['freeze', ['x; php artisan down']],
    'a quote' => ['freeze', ["x'y"]],
    'a leading dash' => ['freeze', ['--force']],
    'empty' => ['freeze', ['']],
    'none' => ['freeze', []],
    '121 characters' => ['freeze', [str_repeat('a', 121)]],
    'no minutes' => ['freeze', ['ok'], ['FREEZE_MINUTES' => '0']],
    'too many minutes' => ['freeze', ['ok'], ['FREEZE_MINUTES' => '121']],
    'minutes that are not a number' => ['freeze', ['ok'], ['FREEZE_MINUTES' => '1;id']],
    'an advance with a bad holder' => ['advance-frozen', [SEAL_TD.'formy-queue:42', 'a b']],
    'an advance with no task definition' => ['advance-frozen', ['', 'ok']],
    'an unfreeze with a bad holder' => ['unfreeze', ['$(id)']],
]);

it('runs one-off tasks on formy-queue\'s network when it is not told one', function () {
    $harness = new SealHarness(['services' => sealServices()]);

    $process = $harness->run(['freeze', 'reseal/7'], ['SUBNETS' => '', 'SECURITY_GROUP' => '']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($harness->state()['runs'][0]['network'])->toBe(['awsvpcConfiguration' => [
            'subnets' => ['subnet-q1', 'subnet-q2'], 'securityGroups' => ['sg-queue'], 'assignPublicIp' => 'DISABLED',
        ]]);
});

it('starts no task when it knows no network for it', function () {
    $harness = new SealHarness(['services' => sealServices(overrides: ['formy-queue' => ['networkConfiguration' => null]])]);

    $process = $harness->run(['freeze', 'reseal/7', SEAL_TD.'formy-queue:41'], ['SUBNETS' => '', 'SECURITY_GROUP' => '']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('needs SUBNETS and SECURITY_GROUP')
        ->and(sealOps($harness))->not->toContain('run-task');
});

it('waits until every writer runs the release it was handed', function () {
    $harness = new SealHarness(['services' => sealServices(42, [
        'formy-api' => ['rollout_polls' => 1],
        'formy-queue' => ['rollout_polls' => 3],
        'formy-scheduler' => ['rollout_polls' => 2],
    ])]);

    $process = $harness->run(['await-release', SEAL_TD.'formy-api:42', SEAL_TD.'formy-queue:42', SEAL_TD.'formy-scheduler:42']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain('Waiting for: formy-queue(rollout=IN_PROGRESS')
        ->and(collect($harness->state()['services'])->pluck('rollout_polls')->all())->toBe([0, 0, 0]);
});

it('fails the wait at once on a failed or rolled back rollout, and on a timeout', function (array $overrides, array $env, string $why) {
    $harness = new SealHarness(['services' => sealServices(42, $overrides)]);

    $process = $harness->run(['await-release', SEAL_TD.'formy-api:42', SEAL_TD.'formy-queue:42', SEAL_TD.'formy-scheduler:42'], $env);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain($why);
})->with([
    'a failed rollout' => [['formy-api' => ['rolloutState' => 'FAILED']], [], 'The formy-api rollout FAILED'],
    'a rollback' => [['formy-queue' => ['taskDefinition' => SEAL_TD.'formy-queue:41']], [], 'formy-queue runs '.SEAL_TD.'formy-queue:41 instead of '.SEAL_TD.'formy-queue:42'],
    'no task running' => [['formy-scheduler' => ['runningCount' => 0]], ['AWAIT_TIMEOUT_SECONDS' => '0'], 'waiting for: formy-scheduler(rollout=COMPLETED,running=0/1'],
    'drained' => [['formy-api' => ['desiredCount' => 0]], ['AWAIT_TIMEOUT_SECONDS' => '0'], 'formy-api(rollout=COMPLETED,running=0/0'],
]);

it('refuses to wait for a release it is not handed', function () {
    $harness = new SealHarness(['services' => sealServices()]);

    $process = $harness->run(['await-release', SEAL_TD.'formy-api:42', '', SEAL_TD.'formy-scheduler:42']);

    expect($process->getExitCode())->toBe(1)
        ->and($harness->calls())->toBe([]);
});

it('re-seals under the freeze from the queue task definition: freeze, advance, check, lift, then retry', function (int $containerExit, int $expected, string $says) {
    $harness = new SealHarness(['exit_code' => $containerExit]);

    $process = $harness->run(['advance-frozen', SEAL_TD.'formy-queue:42', 'deploy-prod/40945268557']);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain($says);
    [$run] = $harness->state()['runs'];
    expect($run['task_definition'])->toBe(SEAL_TD.'formy-queue:42')
        ->and($run['started_by'])->toBe('native-entitlement-advance');
    $script = sealScript($harness);
    $order = array_map(fn ($needle) => strpos($script, $needle), [
        'php artisan native-entitlements:freeze --holder=deploy-prod/40945268557 --minutes=120 --extend && ',
        'php artisan native-entitlements:advance --under-freeze=deploy-prod/40945268557 && ',
        'php artisan native-entitlements:check --strict;',
        'php artisan native-entitlements:unfreeze --holder=deploy-prod/40945268557 || rc=6;',
        'php artisan native-entitlements:retry-failed || rc=4;',
    ]);
    expect($order)->not->toContain(false)
        ->and($order)->toBe(collect($order)->sort()->values()->all())
        // The writers keep serving: nothing goes into maintenance.
        ->and($script)->not->toContain('artisan down')
        ->not->toContain('--acknowledge-writer-drain');
})->with([
    'sealed' => [0, 0, 'Native entitlement state re-sealed under the freeze'],
    'sealed, but the retry failed' => [4, 0, '::warning::The state is re-sealed and entitlement writes are back'],
    'sealed, but still frozen' => [6, 1, 'the freeze held by deploy-prod/40945268557 could not be lifted'],
    'failed' => [1, 1, 'The re-seal task failed (exit=1'],
]);

it('restarts every writer on the task definition it runs, and waits for them', function () {
    $harness = new SealHarness(['services' => sealServices(42), 'restart_polls' => 2, 'fail' => ['update-service' => 1]]);

    $process = $harness->run(['restart']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($harness->state()['restarted'])->toBe(['formy-api', 'formy-queue', 'formy-scheduler'])
        ->and(collect($harness->state()['services'])->pluck('taskDefinition')->all())
        ->toBe([SEAL_TD.'formy-api:42', SEAL_TD.'formy-queue:42', SEAL_TD.'formy-scheduler:42'])
        ->and(collect($harness->state()['services'])->pluck('rollout_polls')->all())->toBe([0, 0, 0]);
});

it('lifts the freeze from the task definition formy-queue runs', function () {
    $harness = new SealHarness(['services' => sealServices()]);

    $process = $harness->run(['unfreeze', 'deploy-prod/40945268557']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain('no longer frozen by deploy-prod/40945268557');
    [$run] = $harness->state()['runs'];
    expect($run['task_definition'])->toBe(SEAL_TD.'formy-queue:41')
        ->and($run['started_by'])->toBe('native-entitlement-unfreeze')
        ->and(sealScript($harness))->toBe('php artisan native-entitlements:unfreeze --holder=deploy-prod/40945268557');
});

it('tries each task definition it is handed until one lifts the freeze', function (array $state, int $expected, int $runs, string $says) {
    $harness = new SealHarness($state);

    $process = $harness->run(['unfreeze', 'deploy-prod/1', SEAL_TD.'formy-queue:41', '', SEAL_TD.'formy-queue:42']);

    expect($process->getExitCode())->toBe($expected, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain($says)
        ->and($harness->state()['runs'] ?? [])->toHaveCount($runs);
})->with([
    'the first lifts it' => [[], 0, 1, 'no longer frozen by deploy-prod/1'],
    'the first cannot start' => [['fail' => ['run-task' => 1]], 0, 1, 'no longer frozen by deploy-prod/1'],
    'the first fails' => [['exit_codes' => [1, 0]], 0, 2, 'no longer frozen by deploy-prod/1'],
    'another holder froze them' => [['exit_codes' => [2]], 0, 1, '::warning::Entitlement writes are frozen by another holder'],
    'none can' => [['exit_codes' => [1, 255]], 1, 2, 'It lapses by itself at most 120 minutes after it was last taken'],
]);

it('stops a freeze or re-seal task still running before it lifts the freeze', function () {
    $task = fn (string $by) => ['started_by' => $by, 'desired' => 'RUNNING', 'lastStatus' => 'RUNNING', 'stop_after_polls' => 2];
    $harness = new SealHarness(['services' => sealServices(), 'tasks' => [
        'arn:task/advance' => $task('native-entitlement-advance'),
        'arn:task/freeze' => $task('native-entitlement-freeze'),
    ]]);

    $process = $harness->run(['unfreeze', 'reseal/7'], ['STOP_TIMEOUT_SECONDS' => '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and(collect($harness->state()['tasks'])->pluck('lastStatus')->all())->toBe(['STOPPED', 'STOPPED']);
    $ops = sealOps($harness);
    expect(array_search('stop-task', $ops))->toBeLessThan(array_search('run-task', $ops));
});

/** A job of a workflow, up to the next one. */
function sealJob(string $workflow, string $name): string
{
    $start = strpos($workflow, "\n  $name:\n");
    expect($start)->toBeInt($name);
    $job = substr($workflow, $start + 1);

    return preg_match('/\n  [a-z][a-z0-9-]*:\n/', $job, $next, PREG_OFFSET_CAPTURE) ? substr($job, 0, $next[0][1]) : $job;
}

it('lifts the freeze its run took in every recovery job, and only warns when the run ended before its gate reported', function () {
    foreach ([
        ['.github/workflows/deploy-prod.yml', 'reseal-recover', 'deploy-prod/${{ github.run_id }}', '[ "$GATE_REPORTED" = "true" ] && [ "$WILL_FREEZE" != "true" ]', '[ "$GATE_REPORTED" != "true" ]'],
        ['.github/workflows/native-entitlement-reseal.yml', 'recover', 'reseal/${{ github.run_id }}', '[ "$REPORTED" = "true" ] && [ "$STALE" != "true" ]', '[ "$REPORTED" != "true" ]'],
    ] as [$path, $name, $holder, $nothingFrozen, $unreported]) {
        $workflow = file_get_contents(sealRepo($path));
        $job = sealJob($workflow, $name);
        $at = fn (string $needle) => strpos($job, $needle);

        // The recovery job lifts the same holder the run froze with.
        expect(substr_count($workflow, 'HOLDER: '.$holder))->toBeGreaterThanOrEqual(2, $path)
            ->and(preg_match_all('/HOLDER: (.+)$/m', $workflow, $holders))->toBeGreaterThan(0)
            ->and(array_values(array_unique($holders[1])))->toBe([$holder], $path)
            ->and($job)->toContain('HOLDER: '.$holder)
            ->and($at('if '.$nothingFrozen.'; then'))->toBeInt($path)
            ->and($at('if ! bash scripts/native-entitlement-seal.sh unfreeze "$HOLDER"'))->toBeGreaterThan($at('if '.$nothingFrozen.'; then'))
            ->and($at('if '.$unreported.'; then'))->toBeGreaterThan($at('if ! bash scripts/native-entitlement-seal.sh unfreeze "$HOLDER"'))
            ->and(substr($job, $at('if '.$unreported.'; then')))
            ->toContain('::warning title=Native entitlement re-seal::')
            ->toMatch('/exit 0\n\s+fi\n\s+echo "::error title=Native entitlement re-seal::[^\n]+\n\s+exit 1$/')
            ->and($job)->not->toContain('restore')->not->toContain('untouched');
    }
});

it('falls back to the Terraform cluster when the job never reported it', function () {
    expect(file_get_contents(sealRepo('infra/terraform/locals.tf')))->toContain('name       = "formy"')
        ->and(file_get_contents(sealRepo('infra/terraform/ecs.tf')))->toContain('name = "${local.name}-prod"');

    foreach (['.github/workflows/deploy-prod.yml', '.github/workflows/native-entitlement-reseal.yml'] as $path) {
        $workflow = file_get_contents(sealRepo($path));
        expect(preg_match_all("/^\\s+CLUSTER: \\$\\{\\{ needs\\.[a-z]+\\.outputs\\.[a-z_]+ \\|\\| '([^']*)' \\}\\}$/m", $workflow, $matches))->toBe(1, $path)
            ->and($matches[1])->toBe(['formy-prod'], $path);
    }
});

/** The writers as `drain` leaves them: the maintenance rule up and no writer task asked for. */
function sealDrained(array $generations = []): array
{
    return sealFleet($generations) + [
        'rules' => sealRules(maintenance: true),
        'desired' => ['formy-api' => 0, 'formy-queue' => 0, 'formy-scheduler' => 0],
    ];
}

/** What a copy of the service's live task definition with that generation registers. */
function sealCopy(string $service, ?string $live, string $generation): array
{
    $copy = sealLiveTaskDefinition($service, SEAL_SERVICES[$service], $live);
    foreach (['taskDefinitionArn', 'revision', 'status', 'requiresAttributes', 'compatibilities', 'registeredAt', 'registeredBy'] as $readOnly) {
        unset($copy[$readOnly]);
    }
    $environment = $copy['containerDefinitions'][0]['environment'];
    $copy['containerDefinitions'][0]['environment'] = $live === null
        ? [...$environment, ['name' => SEAL_GENERATION_VARIABLE, 'value' => $generation]]
        : array_map(fn ($entry) => $entry['name'] === SEAL_GENERATION_VARIABLE ? ['name' => $entry['name'], 'value' => $generation] : $entry, $environment);

    return $copy + ['tags' => [['key' => 'Project', 'value' => 'formy']]];
}

it('switches every service to generation 1 while drained, changing nothing else, and prints the queue task definition', function () {
    // formy-queue already says 0 explicitly; the others leave it unset.
    $harness = new SealHarness(sealDrained(['formy-queue' => '0']));

    $process = $harness->run(['set-generation', '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and(trim($process->getOutput()))->toBe('arn:aws:ecs:us-east-1:111111111111:task-definition/formy-queue:101')
        ->and($process->getErrorOutput())->toContain('Next: advance arn:aws:ecs:us-east-1:111111111111:task-definition/formy-queue:101, then restore');
    $state = $harness->state();
    $registered = collect($state['registrations'])->mapWithKeys(fn ($registration) => [$registration['input']['family'] => $registration['input']]);
    expect($registered->keys()->all())->toBe(array_keys(SEAL_SERVICES));
    foreach (SEAL_SERVICES as $service => $container) {
        expect($registered[$service])->toEqual(sealCopy($service, $service === 'formy-queue' ? '0' : null, '1'), $service);
    }
    // Each service now runs its copy, in this order, formy-queue-documents last.
    expect($state['pointed'])->toBe(array_map(
        fn ($service) => [$service, "arn:aws:ecs:us-east-1:111111111111:task-definition/{$service}:101"],
        array_keys(SEAL_SERVICES),
    ));
    // The writers stay drained: no count is touched, no task run, no rule moved.
    $updates = array_filter($harness->calls(), fn ($call) => $call[1] === 'update-service');
    foreach ($updates as $call) {
        expect($call)->toContain('--task-definition')->not->toContain('--desired-count')->not->toContain('--force-new-deployment');
    }
    expect($state['desired'])->toBe(['formy-api' => 0, 'formy-queue' => 0, 'formy-scheduler' => 0])
        ->and($state)->not->toHaveKey('runs')
        ->and(sealMaintenanceRules($harness))->toHaveCount(1);
});

it('keeps the task definition of a service that already runs the generation, so a second run finishes the first', function () {
    // A first run that stopped after formy-queue.
    $harness = new SealHarness(sealDrained(['formy-api' => '1', 'formy-queue' => '1']));

    $process = $harness->run(['set-generation', '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and(trim($process->getOutput()))->toBe('arn:aws:ecs:us-east-1:111111111111:task-definition/formy-queue:41');
    $state = $harness->state();
    expect(array_column($state['registrations'], 'arn'))->toBe([
        'arn:aws:ecs:us-east-1:111111111111:task-definition/formy-scheduler:101',
        'arn:aws:ecs:us-east-1:111111111111:task-definition/formy-queue-documents:101',
    ])
        ->and(array_column($state['pointed'], 0))->toBe(['formy-scheduler', 'formy-queue-documents'])
        ->and($process->getErrorOutput())->toContain('formy-api already runs generation 1');
});

it('changes nothing unless the writers are drained', function (array $state, string $why) {
    $harness = new SealHarness($state);

    $process = $harness->run(['set-generation', '1']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain($why)->toContain('Nothing was changed')
        ->and(sealOps($harness))->not->toContain('register-task-definition')->not->toContain('update-service');
})->with([
    'no maintenance rule' => [['rules' => sealRules()] + sealDrained(), 'The maintenance rule is not up'],
    'formy-api still asked for' => [['desired' => ['formy-api' => 2, 'formy-queue' => 0, 'formy-scheduler' => 0]] + sealDrained(), 'formy-api asks for 2 task(s)'],
    'a formy-queue task still stopping' => [['tasks' => ['arn:task/q1' => [
        'service' => 'formy-queue', 'desired' => 'STOPPED', 'lastStatus' => 'RUNNING', 'stop_after_polls' => 99,
    ]]] + sealDrained(), 'formy-queue asks for 0 task(s) and runs 1'],
    'listener rules unreadable' => [['fail' => ['describe-rules' => 1]] + sealDrained(), 'cannot tell whether the writers are drained'],
]);

it('takes no other argument, and calls nothing on one it cannot use', function (array $args) {
    $harness = new SealHarness(sealDrained());

    $process = $harness->run(['set-generation', ...$args]);

    expect($process->getExitCode())->toBe(1)
        ->and($harness->calls())->toBe([]);
})->with([
    'none' => [[]],
    'two' => [['2']],
    'a word' => [['one']],
    'generation 1 rolling' => [['1', '--rolling']],
    'an unknown option' => [['0', '--now']],
    'too many' => [['0', '--rolling', 'extra']],
]);

it('stops where ECS would not register a copy, pointing that service at nothing', function () {
    $harness = new SealHarness(['fail' => ['register-task-definition' => 1]] + sealDrained());

    $process = $harness->run(['set-generation', '1']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getOutput())->toBe('')
        ->and($process->getErrorOutput())->toContain('formy-api still runs generation 0')->toContain('run set-generation 1 again to finish')
        ->and($harness->state())->not->toHaveKey('pointed');

    // Run again, it finishes.
    $process = $harness->run(['set-generation', '1']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and(array_column($harness->state()['pointed'], 0))->toBe(array_keys(SEAL_SERVICES));
});

it('rolls back to generation 0 without a drain, then waits for the writers', function () {
    $harness = new SealHarness(sealFleet(sealActivated()));

    $process = $harness->run(['set-generation', '0', '--rolling']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($process->getErrorOutput())->toContain('each run only their expected task definition')
        ->toContain('Commit native_entitlement_authority_generation = 0');
    $state = $harness->state();
    foreach ($state['registrations'] as $registration) {
        $family = $registration['input']['family'];
        expect($registration['input'])->toEqual(sealCopy($family, '1', '0'), $family);
    }
    expect(array_column($state['pointed'], 0))->toBe(array_keys(SEAL_SERVICES));
});

it('will not roll while the writers are drained', function () {
    $harness = new SealHarness(sealDrained(sealActivated()));

    $process = $harness->run(['set-generation', '0', '--rolling']);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain('run set-generation 0 without --rolling')
        ->and(sealOps($harness))->not->toContain('register-task-definition')->not->toContain('update-service');
});

it('keeps the drained Terraform counts and the restore counts in step', function () {
    $api = file_get_contents(sealRepo('infra/terraform/service_api.tf'));
    $queue = file_get_contents(sealRepo('infra/terraform/service_queue.tf'));
    $scheduler = file_get_contents(sealRepo('infra/terraform/scheduler.tf'));
    $outputs = file_get_contents(sealRepo('infra/terraform/outputs.tf'));

    expect($api)->toContain('desired_count   = var.writers_drained ? 0 : var.api_desired_count')
        ->and($queue)->toContain('desired_count   = var.writers_drained ? 0 : var.queue_desired_count')
        // The scheduler ignores desired_count, so the drain is what holds it at zero.
        ->and($scheduler)->toContain('ignore_changes = [desired_count]')
        ->and($outputs)->toMatch('/output "writer_desired_counts".*api\s+= var\.api_desired_count.*queue\s+= var\.queue_desired_count.*scheduler = var\.scheduler_desired_count/s');
});

it('gates every deploy before apply and re-seals only on an explicit manual request, under the freeze', function () {
    $workflow = file_get_contents(sealRepo('.github/workflows/deploy-prod.yml'));
    $job = sealJob($workflow, 'terraform');

    $steps = [
        '- name: terraform plan',
        '- name: verify the release keeps the native entitlement seal',
        '- name: freeze entitlement writes for the re-seal',
        '- name: terraform apply',
        '- name: capture outputs',
        '- name: wait for the release to replace every writer',
        '- name: re-seal the native entitlement state',
        '- name: restart the writers on the new seal',
        '- name: lift the entitlement write freeze',
    ];
    $order = array_map(fn ($step) => strpos($job, $step), $steps);
    expect($order)->not->toContain(false)
        ->and($order)->toBe(collect($order)->sort()->values()->all());

    expect($workflow)
        ->toContain("RESEAL: \${{ github.event_name == 'workflow_dispatch' && inputs.reseal && 'true' || 'false' }}")
        ->toContain('scripts/native-entitlement-seal.sh gate-definition plan')
        ->toContain('frozen_from=$(bash ../../scripts/native-entitlement-seal.sh freeze "$HOLDER")')
        ->toContain('bash ../../scripts/native-entitlement-seal.sh await-release "$API_TASK_DEFINITION" "$QUEUE_TASK_DEFINITION" "$SCHEDULER_TASK_DEFINITION"')
        ->toContain('bash ../../scripts/native-entitlement-seal.sh advance-frozen "$QUEUE_TASK_DEFINITION" "$HOLDER"')
        ->toContain('run: bash ../../scripts/native-entitlement-seal.sh restart')
        ->toContain('bash ../../scripts/native-entitlement-seal.sh unfreeze "$HOLDER" "$FROZEN_FROM" "$QUEUE_TASK_DEFINITION"')
        ->toContain("if: \${{ always() && env.RESEAL == 'true' && steps.freeze.outcome != 'skipped' }}")
        ->toContain('3:false)')
        ->toContain('5:*)');
    // Every re-seal step but the lift runs only on a re-seal, after the one before it.
    foreach (array_slice($steps, 5, 3) as $step) {
        expect(substr($job, strpos($job, $step), 200))->toContain("if: env.RESEAL == 'true'\n");
    }

    $standalone = file_get_contents(sealRepo('.github/workflows/native-entitlement-reseal.yml'));
    $reseal = sealJob($standalone, 'reseal');
    $order = array_map(fn ($step) => strpos($reseal, $step), [
        '- name: check whether the state is stale',
        '- name: freeze entitlement writes',
        '- name: re-seal the native entitlement state',
        '- name: lift the entitlement write freeze',
        '- name: restart the writers on the new seal',
    ]);
    expect($order)->not->toContain(false)
        ->and($order)->toBe(collect($order)->sort()->values()->all())
        ->and($standalone)
        ->toContain("group: deploy-prod\n")
        ->not->toContain('push:')
        ->toContain('scripts/native-entitlement-seal.sh gate-definition live')
        ->toContain('bash ../../scripts/native-entitlement-seal.sh freeze "$HOLDER" "$QUEUE_TASK_DEFINITION"')
        ->toContain('bash ../../scripts/native-entitlement-seal.sh advance-frozen "$QUEUE_TASK_DEFINITION" "$HOLDER"')
        ->toContain("if: \${{ always() && steps.freeze.outcome != 'skipped' }}")
        ->toContain("if: steps.advance.outcome == 'success'");
});

it('never drains the writers for a re-seal any more', function () {
    foreach (['.github/workflows/deploy-prod.yml', '.github/workflows/native-entitlement-reseal.yml'] as $path) {
        $workflow = file_get_contents(sealRepo($path));
        foreach (['writers_drained', 'native-entitlement-seal.sh drain', 'native-entitlement-seal.sh restore', 'native-entitlement-seal.sh advance ', 'native-entitlement-seal.sh untouched', 'native-entitlement-seal.sh set-generation'] as $needle) {
            expect($workflow)->not->toContain($needle, "$path: $needle");
        }
    }
});

it('leaves the authority generation to the committed Terraform default, never to a workflow', function () {
    // A repository variable or workflow input would reach queued runs of
    // older commits too, and a run that sets it would roll out a generation
    // change without the drain. Only the default in variables.tf says it.
    foreach (glob(sealRepo('.github/workflows/*.yml')) as $path) {
        $workflow = file_get_contents($path);
        foreach (['TF_VAR_native_entitlement_authority_generation', 'native_entitlement_authority_generation=', 'FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION', 'set-generation'] as $needle) {
            expect($workflow)->not->toContain($needle, basename($path).": $needle");
        }
    }
    $variables = file_get_contents(sealRepo('infra/terraform/variables.tf'));
    $environment = file_get_contents(sealRepo('infra/terraform/service_common.tf'));
    expect($variables)->toMatch('/variable "native_entitlement_authority_generation" \{\s*type\s+= number\s*default\s+= [01]\s/')
        ->toContain('condition     = contains([0, 1], var.native_entitlement_authority_generation)')
        // Every PHP process reads the same block, all four task definitions alike.
        ->and($environment)->toContain('{ name = "FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION", value = tostring(var.native_entitlement_authority_generation) },')
        ->and(substr_count($environment, 'FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION'))->toBe(1);
    foreach (['service_api.tf' => 'local.api_environment_web', 'service_queue.tf' => 'local.api_environment_queue', 'scheduler.tf' => 'local.api_environment_scheduler', 'service_queue_documents.tf' => 'local.api_environment_queue_documents'] as $file => $local) {
        expect(file_get_contents(sealRepo("infra/terraform/$file")))->toContain("environment = $local\n");
    }
    expect($environment)->toMatch('/api_environment_web\s+= concat\(local\.api_environment,/')
        ->toMatch('/api_environment_queue\s+= concat\(local\.api_environment,/')
        ->toMatch('/api_environment_scheduler\s+= concat\(local\.api_environment,/')
        ->toMatch('/api_environment_queue_documents = concat\(local\.api_environment,/');
});
