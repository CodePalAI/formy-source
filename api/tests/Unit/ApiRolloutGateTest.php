<?php

use Symfony\Component\Process\Process;

/*
 * The order of a deploy's rollouts: the workers that run the api image
 * (formy-queue, formy-queue-documents, formy-scheduler) only wait for the api
 * to migrate, so infra/terraform rolls them only after the api's deployment of
 * the release has completed (terraform_data.api_rollout running
 * scripts/wait-api-rollout.sh). See infra/README.md, "terraform".
 */

function apiRolloutRepo(string $path): string
{
    return dirname(__DIR__, 3).'/'.$path;
}

function apiRolloutBlock(string $file, string $header): string
{
    $contents = file_get_contents(apiRolloutRepo('infra/terraform/'.$file));
    expect(preg_match('/^'.preg_quote($header, '/').' \{\n(.*?)\n\}/ms', $contents, $match))
        ->toBe(1, "{$header} is missing from {$file}");

    return $match[1];
}

const API_ROLLOUT_TD = 'arn:aws:ecs:us-east-1:111111111111:task-definition/formy-api:42';
const API_ROLLOUT_OLD_TD = 'arn:aws:ecs:us-east-1:111111111111:task-definition/formy-api:41';

/**
 * Runs the script against a fake `aws` that answers each describe-services
 * call with the next of $answers (the last one repeats). An answer is the
 * deployments, one [taskDefinition, status, rolloutState, running, desired]
 * per row, or a string: an error the call fails with.
 *
 * @param  list<list<list<string|int>>|string>  $answers
 * @return array{0: Process, 1: int} the run and how many calls it made
 */
function apiRolloutRun(array $answers, array $env = []): array
{
    $dir = sys_get_temp_dir().'/api-rollout-'.bin2hex(random_bytes(6));
    mkdir($dir.'/bin', 0777, true);

    foreach (array_values($answers) as $i => $answer) {
        if (is_string($answer)) {
            file_put_contents("{$dir}/answer-{$i}.err", $answer."\n");

            continue;
        }
        $rows = array_map(fn (array $row) => implode("\t", $row), $answer);
        file_put_contents("{$dir}/answer-{$i}", $rows === [] ? '' : implode("\n", $rows)."\n");
    }
    $last = count($answers) - 1;

    file_put_contents($dir.'/bin/aws', <<<SH
#!/usr/bin/env bash
set -eu
printf '%s\\n' "\$*" >> '{$dir}/calls'
n=\$(( \$(wc -l < '{$dir}/calls') - 1 ))
[ "\$n" -le {$last} ] || n={$last}
if [ -f "{$dir}/answer-\$n.err" ]; then cat "{$dir}/answer-\$n.err" >&2; exit 255; fi
cat "{$dir}/answer-\$n"
SH);
    chmod($dir.'/bin/aws', 0755);

    $process = new Process(['bash', apiRolloutRepo('scripts/wait-api-rollout.sh')], null, $env + [
        'CLUSTER' => 'formy',
        'SERVICE' => 'formy-api',
        'TASK_DEFINITION' => API_ROLLOUT_TD,
        'POLL_SECONDS' => '0',
        'TIMEOUT_SECONDS' => '30',
        'MISSING_GRACE_SECONDS' => '0',
        'PATH' => $dir.'/bin:'.getenv('PATH'),
    ], timeout: 60);
    $process->run();

    $calls = is_file($dir.'/calls') ? file($dir.'/calls', FILE_IGNORE_NEW_LINES) : [];
    expect($calls)->each->toContain('ecs describe-services --cluster formy --services formy-api');

    return [$process, count($calls)];
}

it('lets the workers roll once the api runs the release', function () {
    [$process, $calls] = apiRolloutRun([
        [[API_ROLLOUT_TD, 'PRIMARY', 'IN_PROGRESS', 0, 2], [API_ROLLOUT_OLD_TD, 'ACTIVE', 'COMPLETED', 2, 2]],
        'An error occurred (ThrottlingException) when calling the DescribeServices operation: Rate exceeded',
        [[API_ROLLOUT_TD, 'PRIMARY', 'IN_PROGRESS', 2, 2], [API_ROLLOUT_OLD_TD, 'ACTIVE', 'COMPLETED', 2, 2]],
        [[API_ROLLOUT_TD, 'PRIMARY', 'COMPLETED', 2, 2]],
    ]);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and($calls)->toBe(4)
        ->and($process->getErrorOutput())->toContain('describe-services failed: An error occurred (ThrottlingException)')
        ->and($process->getErrorOutput())->toContain('the workers may roll');
});

it('lets them roll at once when the api already runs it', function () {
    [$process, $calls] = apiRolloutRun([[[API_ROLLOUT_TD, 'PRIMARY', 'COMPLETED', 2, 2]]]);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())->and($calls)->toBe(1);
});

it('keeps the workers on the previous release when the api does not complete', function (array $answers, array $env, string $said) {
    [$process] = apiRolloutRun($answers, $env);

    expect($process->getExitCode())->toBe(1)
        ->and($process->getErrorOutput())->toContain($said)
        ->and($process->getErrorOutput())->toContain('the workers stay on the previous release')
        ->and($process->getErrorOutput())->not->toContain('the workers may roll');
})->with([
    'its deployment failed' => [[
        [[API_ROLLOUT_TD, 'PRIMARY', 'IN_PROGRESS', 0, 2], [API_ROLLOUT_OLD_TD, 'ACTIVE', 'COMPLETED', 2, 2]],
        [[API_ROLLOUT_OLD_TD, 'PRIMARY', 'IN_PROGRESS', 2, 2], [API_ROLLOUT_TD, 'ACTIVE', 'FAILED', 0, 2]],
    ], [], "formy-api's deployment of ".API_ROLLOUT_TD.' FAILED'],
    'the circuit breaker rolled it back' => [[
        [[API_ROLLOUT_TD, 'PRIMARY', 'IN_PROGRESS', 0, 2], [API_ROLLOUT_OLD_TD, 'ACTIVE', 'COMPLETED', 2, 2]],
        [[API_ROLLOUT_OLD_TD, 'PRIMARY', 'COMPLETED', 2, 2]],
    ], ['MISSING_GRACE_SECONDS' => '600'], 'rolled it back or replaced it'],
    'it never appeared' => [[
        [[API_ROLLOUT_OLD_TD, 'PRIMARY', 'COMPLETED', 2, 2]],
    ], [], 'rolled it back or replaced it'],
    'a newer deployment replaced it' => [[
        [[API_ROLLOUT_TD, 'PRIMARY', 'IN_PROGRESS', 0, 2]],
        [['arn:aws:ecs:us-east-1:111111111111:task-definition/formy-api:43', 'PRIMARY', 'IN_PROGRESS', 0, 2], [API_ROLLOUT_TD, 'ACTIVE', 'IN_PROGRESS', 1, 2]],
        [['arn:aws:ecs:us-east-1:111111111111:task-definition/formy-api:43', 'PRIMARY', 'COMPLETED', 2, 2]],
    ], ['MISSING_GRACE_SECONDS' => '600'], 'rolled it back or replaced it'],
    'it outlasted the timeout' => [[
        [[API_ROLLOUT_TD, 'PRIMARY', 'IN_PROGRESS', 1, 2], [API_ROLLOUT_OLD_TD, 'ACTIVE', 'COMPLETED', 2, 2]],
    ], ['TIMEOUT_SECONDS' => '1', 'POLL_SECONDS' => '1'], 'within 1s (PRIMARY/IN_PROGRESS, 1/2 running)'],
    'ECS never answered' => [[
        'Could not connect to the endpoint URL',
    ], ['TIMEOUT_SECONDS' => '1', 'POLL_SECONDS' => '1'], 'within 1s (describe-services failed: Could not connect'],
]);

it('waits a little for a deployment that has not been listed yet', function () {
    [$process, $calls] = apiRolloutRun([
        [[API_ROLLOUT_OLD_TD, 'PRIMARY', 'COMPLETED', 2, 2]],
        [[API_ROLLOUT_TD, 'PRIMARY', 'COMPLETED', 2, 2]],
    ], ['MISSING_GRACE_SECONDS' => '30']);

    expect($process->getExitCode())->toBe(0, $process->getErrorOutput())->and($calls)->toBe(2);
});

it('rolls every worker that runs the api image only after the api', function () {
    $gate = apiRolloutBlock('service_api.tf', 'resource "terraform_data" "api_rollout"');

    // Re-runs for every new api task definition, and is absent while the
    // writers are drained by hand (a drained activation's own task migrates
    // then). A re-seal no longer drains, so it waits here like any deploy.
    expect($gate)->toMatch('/^\s*count\s*=\s*var\.writers_drained \? 0 : 1$/m')
        ->and($gate)->toMatch('/^\s*triggers_replace\s*=\s*\[aws_ecs_service\.api\.task_definition\]$/m')
        ->and($gate)->toContain('command = "bash ${path.module}/../../scripts/wait-api-rollout.sh"')
        ->and($gate)->toMatch('/SERVICE\s*=\s*aws_ecs_service\.api\.name/')
        ->and($gate)->toMatch('/TASK_DEFINITION\s*=\s*aws_ecs_service\.api\.task_definition/');

    // Every service whose task runs the api image, other than the api itself
    // (which runs the api-web image and migrates), is a worker that waits.
    $workers = [];
    foreach (glob(apiRolloutRepo('infra/terraform/*.tf')) as $file) {
        $contents = file_get_contents($file);
        preg_match_all('/^resource "aws_ecs_task_definition" "(\w+)" \{\n(.*?)\n\}/ms', $contents, $definitions, PREG_SET_ORDER);
        foreach ($definitions as [, $name, $body]) {
            if (preg_match('/image\s*=\s*local\.image_api\b(?!web)/', $body)) {
                $workers[] = $name;
            }
        }
    }
    sort($workers);
    expect($workers)->toBe(['queue', 'queue_documents', 'scheduler']);

    foreach (['service_queue.tf' => 'queue', 'service_queue_documents.tf' => 'queue_documents', 'scheduler.tf' => 'scheduler'] as $file => $service) {
        $block = apiRolloutBlock($file, 'resource "aws_ecs_service" "'.$service.'"');
        expect($block)->toContain("task_definition = aws_ecs_task_definition.{$service}.arn")
            ->and($block)->toMatch('/^\s*depends_on\s*=\s*\[terraform_data\.api_rollout\]$/m');
    }
});

it('gives the apply room to wait for the api before the job times out', function () {
    $workflow = file_get_contents(apiRolloutRepo('.github/workflows/deploy-prod.yml'));
    expect(preg_match('/\n  terraform:\n(.*?)\n  wait-stable:\n/s', $workflow, $job))->toBe(1);

    // The gate waits up to 20 minutes; plan and the rest of the apply take a
    // few. A job timeout mid-apply would leave the state lock behind.
    expect($job[1])->toContain("timeout-minutes: \${{ github.event_name == 'workflow_dispatch' && inputs.reseal && 90 || 45 }}");

    $script = file_get_contents(apiRolloutRepo('scripts/wait-api-rollout.sh'));
    expect($script)->toContain('TIMEOUT_SECONDS="${TIMEOUT_SECONDS:-1200}"');
});
