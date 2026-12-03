<?php

// FORMY-APP-SES-SCOPE. The Nuxt client's task role has no policy: the client
// makes no AWS calls. infra/terraform/ecs.tf.

function taskRoleScopeEcs(): string
{
    $path = dirname(__DIR__, 3).'/infra/terraform/ecs.tf';
    expect(is_file($path))->toBeTrue('infra/terraform/ecs.tf is missing');

    return preg_replace('/#.*$/m', '', file_get_contents($path));
}

it('gives the Nuxt client\'s task role no policy, and keeps the role for its task definition', function () {
    $ecs = taskRoleScopeEcs();

    expect($ecs)
        ->toContain('resource "aws_iam_role" "task_client"')
        ->not->toMatch('/role\s*=\s*aws_iam_role\.task_client\./')
        ->not->toContain('resource "aws_iam_role_policy_attachment" "task_client');
});
