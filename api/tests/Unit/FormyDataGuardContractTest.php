<?php

// Formy's data refuses every identity in the shared AWS account but Formy's
// own (infra/terraform/formy_data_guard.tf, infra/README.md "Shared account").
// These tests pin that every Formy secret and every bucket holding
// respondents' files or Formy's access logs carries the Deny, that Formy's
// own runtime identities stay on its list, and that the policy actions an
// operator needs to repair a policy are never denied.

function formyDataGuardTerraformDir(): string
{
    return dirname(__DIR__, 3).'/infra/terraform';
}

function formyDataGuardFile(string $name): string
{
    $path = formyDataGuardTerraformDir().'/'.$name;

    expect(is_file($path))->toBeTrue("{$name} is missing");

    return file_get_contents($path);
}

function formyDataGuardBlock(string $contents, string $header): string
{
    $pattern = '/^'.preg_quote($header, '/').' \{\n(.*?)\n\}/ms';

    expect(preg_match($pattern, $contents, $match))->toBe(1, "{$header} is missing");

    return $match[1];
}

it('guards every Formy secret', function () {
    $declared = [];
    foreach (glob(formyDataGuardTerraformDir().'/*.tf') as $file) {
        preg_match_all('/^resource "aws_secretsmanager_secret" "([a-z0-9_]+)"/m', file_get_contents($file), $matches);
        $declared = [...$declared, ...$matches[1]];
    }
    $guard = formyDataGuardFile('formy_data_guard.tf');
    preg_match('/formy_data_secrets = merge\((.*?)\n  \)/s', $guard, $map);

    expect($declared)->not->toBeEmpty()
        ->and($map)->not->toBeEmpty();
    foreach ($declared as $secret) {
        expect($map[1])->toMatch("/\\baws_secretsmanager_secret\\.{$secret}\\b/", "{$secret} is not guarded");
    }

    $policy = formyDataGuardBlock($guard, 'resource "aws_secretsmanager_secret_policy" "formy_data"');
    expect($policy)->toContain('for_each = local.formy_data_secrets')
        ->and($policy)->toContain('data.aws_iam_policy_document.formy_data_secret.json');
});

it('guards the uploads bucket and both access-log buckets', function () {
    $guard = formyDataGuardFile('formy_data_guard.tf');
    $buckets = formyDataGuardBlock($guard, 'locals');
    foreach (['uploads', 'uploads_access_logs', 'edge_access_logs'] as $bucket) {
        expect($buckets)->toMatch('/^\s*'.$bucket.'\s*=\s*aws_s3_bucket\.'.$bucket.'\.arn$/m');
    }

    expect(formyDataGuardBlock($guard, 'resource "aws_s3_bucket_policy" "uploads"'))
        ->toContain('data.aws_iam_policy_document.formy_data_bucket["uploads"].json');
    expect(formyDataGuardBlock(formyDataGuardFile('s3_access_logs.tf'), 'data "aws_iam_policy_document" "uploads_access_logs"'))
        ->toContain('source_policy_documents = [data.aws_iam_policy_document.formy_data_bucket["uploads_access_logs"].json]');
    expect(formyDataGuardBlock(formyDataGuardFile('edge_access_logs.tf'), 'data "aws_iam_policy_document" "edge_access_logs"'))
        ->toContain('source_policy_documents = [data.aws_iam_policy_document.formy_data_bucket["edge_access_logs"].json]');

    // S3 keeps one policy per bucket: a second resource would replace this one.
    $uploadsPolicies = 0;
    foreach (glob(formyDataGuardTerraformDir().'/*.tf') as $file) {
        preg_match_all('/^resource "aws_s3_bucket_policy" "[a-z0-9_]+" \{\n(.*?)\n\}/ms', file_get_contents($file), $blocks);
        foreach ($blocks[1] as $block) {
            $uploadsPolicies += preg_match('/^\s*bucket\s*=\s*aws_s3_bucket\.uploads\.id$/m', $block);
        }
    }
    expect($uploadsPolicies)->toBe(1);
});

it('denies only to identities that are not Formy, and never to AWS services', function () {
    $guard = formyDataGuardFile('formy_data_guard.tf');
    $principals = formyDataGuardBlock($guard, 'locals');
    foreach ([
        'aws_iam_role.task_app.arn',
        'aws_iam_role.task_client.arn',
        'aws_iam_role.task_exec.arn',
        ':role/formy-gha-deploy"',
        ':user/tomer-mac-cli"',
        'AWSReservedSSO_AdministratorAccess_*"',
    ] as $principal) {
        expect($principals)->toContain($principal);
    }

    foreach ([
        formyDataGuardBlock($guard, 'data "aws_iam_policy_document" "formy_data_bucket"'),
        formyDataGuardBlock($guard, 'data "aws_iam_policy_document" "formy_data_secret"'),
    ] as $document) {
        $statements = preg_split('/^  statement \{/m', $document);
        array_shift($statements);
        expect($statements)->not->toBeEmpty();
        foreach ($statements as $statement) {
            expect($statement)->toMatch('/effect\s*=\s*"Deny"/')
                ->and($statement)->toMatch('/test\s*=\s*"ArnNotLike"\s*\n\s*variable\s*=\s*"aws:PrincipalArn"\s*\n\s*values\s*=\s*local\.formy_data_principals/')
                ->and($statement)->toMatch('/test\s*=\s*"Bool"\s*\n\s*variable\s*=\s*"aws:PrincipalIsAWSService"\s*\n\s*values\s*=\s*\["false"\]/');
        }
    }
});

it('never denies the actions that repair a policy', function () {
    $guard = formyDataGuardFile('formy_data_guard.tf');
    preg_match_all('/actions = \[(.*?)\]/s', $guard, $lists);
    $actions = [];
    foreach ($lists[1] as $list) {
        preg_match_all('/"([a-z0-9]+:[A-Za-z*]+)"/', $list, $names);
        $actions = [...$actions, ...$names[1]];
    }

    expect($actions)->toContain('s3:GetObject*')
        ->and($actions)->toContain('secretsmanager:GetSecretValue');
    foreach ($actions as $action) {
        expect($action)->not->toMatch('/(Policy|ResourcePolicy)$/')
            ->and($action)->not->toBeIn(['s3:*', 'secretsmanager:*', '*']);
    }
});
