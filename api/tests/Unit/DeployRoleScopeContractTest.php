<?php

// FORMY-DEPLOY-ESC R2a. The deploy role formy-gha-deploy lives in an account
// it shares with CodePal, Ponder, Reely and Agentical. infra/bootstrap/main.tf
// keeps its writes at Formy's resources. These tests pin that, and that every
// name infra/terraform gives a resource still falls inside the scope, so a
// rename there fails here instead of in the next deploy's apply.

function deployScopeRepo(): string
{
    return dirname(__DIR__, 3);
}

function deployScopeBootstrap(): string
{
    $path = deployScopeRepo().'/infra/bootstrap/main.tf';
    expect(is_file($path))->toBeTrue('infra/bootstrap/main.tf is missing');

    return file_get_contents($path);
}

/** The body of the top-level block that starts with $header. */
function deployScopeBlock(string $contents, string $header): string
{
    $pattern = '/^'.preg_quote($header, '/').' \{\n(.*?)\n\}/ms';
    expect(preg_match($pattern, $contents, $match))->toBe(1, "{$header} is missing");

    return $match[1];
}

/** The body of the statement with this sid, inside a policy document body. */
function deployScopeStatement(string $document, string $sid): string
{
    $pattern = '/^  statement \{\n(?:(?!^  \}).)*?sid\s*=\s*"'.preg_quote($sid, '/').'".*?\n  \}/ms';
    expect(preg_match($pattern, $document, $match))->toBe(1, "statement {$sid} is missing");

    return $match[0];
}

/** @return list<string> every quoted string in $hcl */
function deployScopeStrings(string $hcl): array
{
    preg_match_all('/"([^"\n]*)"/', preg_replace('/#.*$/m', '', $hcl), $matches);

    return $matches[1];
}

/** @return list<string> one attribute's literal value on every resource of a type in infra/terraform */
function deployScopeTerraformNames(string $type, string $attribute): array
{
    $names = [];
    foreach (glob(deployScopeRepo().'/infra/terraform/*.tf') as $file) {
        $contents = file_get_contents($file);
        preg_match_all('/^resource "'.preg_quote($type, '/').'" "[a-z0-9_]+" \{\n(.*?)\n\}/ms', $contents, $blocks);
        foreach ($blocks[1] as $block) {
            if (preg_match('/^  '.preg_quote($attribute, '/').'\s*=\s*(.+)$/m', $block, $value)) {
                $names[] = trim($value[1]);
            }
        }
    }
    expect($names)->not->toBeEmpty("infra/terraform declares no {$type}");

    return $names;
}

it('denies every request outside us-east-1', function () {
    $document = deployScopeBlock(deployScopeBootstrap(), 'data "aws_iam_policy_document" "deploy_deny_outside_formy_workloads"');
    $statement = deployScopeStatement($document, 'DenyOutsideUsEast1');

    expect($statement)->toContain('effect    = "Deny"')
        ->and($statement)->toMatch('/actions\s*=\s*\["\*"\]/')
        ->and($statement)->toMatch('/resources\s*=\s*\["\*"\]/')
        ->and($statement)->toContain('test     = "StringNotEquals"')
        ->and($statement)->toContain('variable = "aws:RequestedRegion"')
        ->and($statement)->toContain('values   = [var.region]');
});

it('attaches the deny policies to the deploy role', function () {
    $main = deployScopeBootstrap();
    $policy = deployScopeBlock($main, 'resource "aws_iam_policy" "deploy_deny_outside_formy"');
    $attachment = deployScopeBlock($main, 'resource "aws_iam_role_policy_attachment" "deploy_deny_outside_formy"');

    expect($policy)->toContain('edge      = data.aws_iam_policy_document.deploy_deny_outside_formy_edge.json')
        ->and($policy)->toContain('workloads = data.aws_iam_policy_document.deploy_deny_outside_formy_workloads.json')
        // Outside policy/formy*, which the deploy may write.
        ->and($policy)->toContain('name        = "security-pass-deny-outside-formy-${each.key}"')
        ->and($attachment)->toContain('for_each   = aws_iam_policy.deploy_deny_outside_formy')
        ->and($attachment)->toContain('role       = aws_iam_role.deploy.name');
});

it('stops the deploy role changing itself or attaching a policy Formy does not own', function () {
    // FORMY-DEPLOY-ESC R1/R2. role/formy* covers formy-gha-deploy, so without
    // this a stolen deploy credential could detach the denies above.
    $main = deployScopeBootstrap();
    $policy = deployScopeBlock($main, 'resource "aws_iam_policy" "deploy_deny_outside_formy"');
    $document = deployScopeBlock($main, 'data "aws_iam_policy_document" "deploy_deny_self_escalation"');

    $self = deployScopeStatement($document, 'DenyDeployRoleChangingItself');
    expect($policy)->toContain('self      = data.aws_iam_policy_document.deploy_deny_self_escalation.json')
        ->and($self)->toContain('effect = "Deny"')
        ->and($self)->toContain('resources = [aws_iam_role.deploy.arn]');
    foreach (['iam:AttachRolePolicy', 'iam:DetachRolePolicy', 'iam:PutRolePolicy', 'iam:DeleteRolePolicy', 'iam:UpdateAssumeRolePolicy', 'iam:DeleteRolePermissionsBoundary'] as $action) {
        expect($self)->toContain("\"{$action}\"");
    }

    $attach = deployScopeStatement($document, 'DenyAttachingPoliciesFormyDoesNotOwn');
    expect($attach)->toContain('"iam:AttachRolePolicy"')
        ->and($attach)->toContain('test     = "ArnNotLike"')
        ->and($attach)->toContain('variable = "iam:PolicyARN"')
        ->and($attach)->toContain(':policy/formy*"');

    // Every managed policy infra/terraform attaches has to stay attachable.
    foreach (deployScopeTerraformNames('aws_iam_role_policy_attachment', 'policy_arn') as $arn) {
        expect(deployScopeStrings($attach))->toContain(trim($arn, '"'));
    }
});

it('keeps Route 53, CloudFront, SES and ECS writes on Formy resources only', function () {
    $main = deployScopeBootstrap();
    $edge = deployScopeBlock($main, 'data "aws_iam_policy_document" "deploy_deny_outside_formy_edge"');
    $workloads = deployScopeBlock($main, 'data "aws_iam_policy_document" "deploy_deny_outside_formy_workloads"');

    $scoped = [
        [$edge, 'DenyRoute53OutsideFormyZones', 'route53:ChangeResourceRecordSets', 'local.formy_route53_zone_ids'],
        [$edge, 'DenyCloudFrontDistributionsOutsideFormy', 'cloudfront:UpdateDistribution', 'local.formy_cloudfront_distribution_ids'],
        [$edge, 'DenyCloudFrontFunctionsOutsideFormy', 'cloudfront:GetFunction', 'function/formy-*'],
        [$edge, 'DenyCloudFrontResponseHeadersPoliciesOutsideFormy', 'cloudfront:UpdateResponseHeadersPolicy', 'local.formy_cloudfront_response_headers_policy_ids'],
        [$edge, 'DenyCloudFrontOriginAccessControlsOutsideFormy', 'cloudfront:UpdateOriginAccessControl', 'local.formy_cloudfront_origin_access_control_ids'],
        [$workloads, 'DenySesOutsideFormy', 'ses:SendRawEmail', 'identity/${local.formy_ses_identity}'],
        [$workloads, 'DenyEcsOutsideFormy', 'ecs:UpdateService', 'service/formy-prod/*'],
    ];
    foreach ($scoped as [$document, $sid, $action, $scope]) {
        $statement = deployScopeStatement($document, $sid);
        expect($statement)->toContain('effect = "Deny"', $sid)
            ->and($statement)->toContain("\"{$action}\"", $sid)
            ->and($statement)->toContain('not_resources', $sid)
            ->and($statement)->toContain($scope, $sid);
    }

    $ses = deployScopeStatement($workloads, 'DenySesOutsideFormy');
    expect($ses)->toContain('configuration-set/formy-*')
        ->and(deployScopeBlock($main, 'locals'))->toMatch('/^  formy_ses_identity\s*= "formy\.co\.il"$/m');

    $tasks = deployScopeStatement($workloads, 'DenyEcsTasksOutsideFormyCluster');
    expect($tasks)->toContain('"ecs:RunTask"')
        ->and($tasks)->toContain('"ecs:StartTask"')
        ->and($tasks)->toContain('test     = "StringNotEquals"')
        ->and($tasks)->toContain('variable = "ecs:cluster"')
        ->and($tasks)->toContain('values   = [local.formy_ecs_cluster_arn, local.formy_ecs_cluster_name]')
        ->and(deployScopeBlock($main, 'locals'))->toMatch('/^  formy_ecs_cluster_name\s*= "formy-prod"$/m');

    // A task definition from another product can't run on Formy's cluster either.
    expect(deployScopeStatement($workloads, 'DenyEcsOutsideFormy'))->toContain('"ecs:RunTask"')
        ->and(deployScopeStatement($workloads, 'DenyEcsOutsideFormy'))->toContain('"ecs:StartTask"');

    // The SES calls IAM can't scope are denied outright, never allowed on "*".
    $accountWide = deployScopeStatement($workloads, 'DenySesAccountWideWrites');
    foreach (['ses:PutIdentityPolicy', 'ses:CreateReceiptRule', 'ses:UpdateAccountSendingEnabled'] as $action) {
        expect($accountWide)->toContain("\"{$action}\"");
    }
});

it('names every Formy ID the deny policies exempt', function () {
    preg_match('/^locals \{\n(.*?)\n\}/ms', deployScopeBootstrap(), $locals);
    $ids = static function (string $name) use ($locals): array {
        expect(preg_match('/'.$name.' = \[\n(.*?)\n  \]/s', $locals[1], $list))->toBe(1, "{$name} is missing");

        return deployScopeStrings($list[1]);
    };

    expect($ids('formy_route53_zone_ids'))->toBe(['Z093460728TT1UJ3QZUNC', 'Z03809672B4UT1YVABA6X'])
        ->and($ids('formy_cloudfront_distribution_ids'))->toBe(['EI9CTGU9OOL2Y', 'E1IRHHVWPEDVWT'])
        ->and($ids('formy_cloudfront_response_headers_policy_ids'))->toHaveCount(2)
        ->and($ids('formy_cloudfront_origin_access_control_ids'))->toBe(['E3HI9DNA2NV16S']);

    // One CloudFront distribution and one response headers policy per id.
    $distributions = deployScopeTerraformNames('aws_cloudfront_distribution', 'comment');
    $headers = deployScopeTerraformNames('aws_cloudfront_response_headers_policy', 'name');
    $controls = deployScopeTerraformNames('aws_cloudfront_origin_access_control', 'name');
    expect($distributions)->toHaveCount(2)
        ->and($headers)->toHaveCount(2)
        ->and($controls)->toHaveCount(1);
});

it('lets the deploy create and delete only the roles infra/terraform declares', function () {
    $main = deployScopeBootstrap();
    $permissions = deployScopeBlock($main, 'data "aws_iam_policy_document" "deploy_permissions"');

    $create = deployScopeStatement($permissions, 'IAMCreateAndDeleteWorkloadRoles');
    expect($create)->toContain('actions   = ["iam:CreateRole", "iam:DeleteRole"]')
        ->and($create)->toContain('concat(local.ecs_task_role_names, [local.nat_instance_name])')
        ->and($create)->not->toContain('role/formy*');

    // No other statement grants either action.
    expect(substr_count($permissions, '"iam:CreateRole"'))->toBe(1)
        ->and(substr_count($permissions, '"iam:DeleteRole"'))->toBe(1);

    preg_match('/ecs_task_role_names = \[(.*?)\]/', $main, $ecs);
    preg_match('/nat_instance_name = "([^"]+)"/', $main, $nat);
    $allowed = [...deployScopeStrings($ecs[1]), $nat[1]];

    $declared = array_map(
        static fn (string $name): string => str_replace('${local.name}', 'formy', trim($name, '"')),
        deployScopeTerraformNames('aws_iam_role', 'name'),
    );
    sort($allowed);
    sort($declared);
    expect($declared)->toBe($allowed);

    $profiles = deployScopeStatement($permissions, 'IAMNatInstanceProfile');
    expect($profiles)->toContain('"iam:CreateInstanceProfile"')
        ->and($profiles)->toContain('instance-profile/${local.nat_instance_name}');
});

it('grants no IAM user or access key action', function () {
    $permissions = deployScopeBlock(deployScopeBootstrap(), 'data "aws_iam_policy_document" "deploy_permissions"');
    $actions = array_filter(deployScopeStrings($permissions), static fn (string $s): bool => str_starts_with($s, 'iam:'));

    foreach ($actions as $action) {
        expect($action === 'iam:ListUsers' || ! preg_match('/User|AccessKey/', $action))->toBeTrue("{$action} is granted");
    }
    expect($permissions)->not->toContain(':user/');
});

it('keeps logs, s3, secrets and parameters on Formy names', function () {
    $permissions = deployScopeBlock(deployScopeBootstrap(), 'data "aws_iam_policy_document" "deploy_permissions"');
    $core = deployScopeStatement($permissions, 'CoreInfraAndDeployServices');
    foreach (['logs:*', 's3:*', 'secretsmanager:*', 'ssm:*', 'route53domains:*'] as $wide) {
        expect($core)->not->toContain("\"{$wide}\"");
    }

    expect(deployScopeStatement($permissions, 'FormyLogGroups'))->toContain('log-group:/ecs/formy/*')
        ->and(deployScopeStatement($permissions, 'FormyLogGroups'))->toContain(':delivery-source:formy-*"')
        ->and(deployScopeStatement($permissions, 'FormyLogGroups'))->toContain(':delivery-destination:formy-*"')
        ->and(deployScopeStatement($permissions, 'FormyBuckets'))->toContain('"arn:aws:s3:::formy-*"')
        ->and(deployScopeStatement($permissions, 'FormySecrets'))->toContain(':secret:formy/*"')
        ->and(deployScopeStatement($permissions, 'FormyParameters'))->toContain(':parameter/formy/*"');

    // Every statement that grants one of these on "*" grants only names.
    foreach (['ListLogGroups', 'ListBuckets', 'ListSecretsAndParameters'] as $sid) {
        foreach (deployScopeStrings(deployScopeStatement($permissions, $sid)) as $string) {
            if (str_contains($string, ':')) {
                expect($string)->toMatch('/^(logs|s3|secretsmanager|ssm):(Describe|List|Get(AccountPublicAccessBlock|RandomPassword)$)/', "{$sid} grants {$string}");
            }
        }
    }

    // infra/terraform still names its resources inside that scope.
    foreach (deployScopeTerraformNames('aws_cloudwatch_log_group', 'name') as $name) {
        expect($name)->toStartWith('"/ecs/${local.name}/');
    }
    foreach (deployScopeTerraformNames('aws_cloudwatch_log_delivery_destination', 'name') as $name) {
        expect($name)->toStartWith('"${local.name}-');
    }
    foreach (deployScopeTerraformNames('aws_cloudwatch_log_delivery_source', 'name') as $name) {
        expect($name)->toMatch('/^local\.[a-z_]+_log_delivery_source_name$/');
    }
    preg_match_all('/^  [a-z_]+_log_delivery_source_name\s*=\s*(.+)$/m', file_get_contents(deployScopeRepo().'/infra/terraform/edge_access_logs.tf'), $sources);
    expect($sources[1])->toHaveCount(2);
    foreach ($sources[1] as $name) {
        expect($name)->toStartWith('"${local.name}-');
    }
    foreach (deployScopeTerraformNames('aws_secretsmanager_secret', 'name') as $name) {
        expect($name)->toStartWith('"${local.name}/');
    }
    foreach (deployScopeTerraformNames('aws_s3_bucket', 'bucket') as $name) {
        expect($name)->toMatch('/^("\$\{local\.name\}-|local\.edge_access_logs_bucket$)/');
    }
    foreach (deployScopeTerraformNames('aws_cloudfront_function', 'name') as $name) {
        expect($name)->toStartWith('"${local.name}-');
    }
    foreach (deployScopeTerraformNames('aws_sesv2_configuration_set', 'configuration_set_name') as $name) {
        expect($name)->toStartWith('"${local.name}-');
    }
    expect(file_get_contents(deployScopeRepo().'/infra/terraform/edge_access_logs.tf'))
        ->toContain('edge_access_logs_bucket = "${local.name}-edge-access-logs-${local.account_id}"')
        ->and(file_get_contents(deployScopeRepo().'/infra/terraform/site_cdn.tf'))
        ->toContain('site_cdn_origin_secret_parameter     = "/${local.name}/prod/site-cdn-origin-secret"')
        ->and(file_get_contents(deployScopeRepo().'/infra/terraform/locals.tf'))
        ->toMatch('/^  name\s*=\s*"formy"$/m');
});

it('refuses every Formy role the CloudTrail bucket', function () {
    $document = deployScopeBlock(deployScopeBootstrap(), 'data "aws_iam_policy_document" "cloudtrail_bucket"');
    $statement = deployScopeStatement($document, 'DenyFormyRoles');

    expect($statement)->toContain('effect = "Deny"')
        ->and($statement)->toMatch('/actions = \["s3:\*"\]/')
        ->and($statement)->toContain('aws_s3_bucket.cloudtrail.arn,')
        ->and($statement)->toContain('"${aws_s3_bucket.cloudtrail.arn}/*"')
        ->and($statement)->toContain('variable = "aws:PrincipalArn"')
        ->and($statement)->toContain('role/formy*');

    expect(deployScopeBlock(deployScopeBootstrap(), 'resource "aws_s3_bucket_versioning" "cloudtrail"'))
        ->toContain('status = "Enabled"');
});

it('records every region, keeps the trail\'s logs 400 days and an overwritten original 30', function () {
    $main = deployScopeBootstrap();

    expect(deployScopeBlock($main, 'resource "aws_cloudtrail" "this"'))
        ->toMatch('/^  is_multi_region_trail\s*=\s*true$/m')
        ->toMatch('/^  include_global_service_events\s*=\s*true$/m');

    $lifecycle = deployScopeBlock($main, 'resource "aws_s3_bucket_lifecycle_configuration" "cloudtrail"');
    expect($lifecycle)->toMatch('/expiration \{\s*days\s*=\s*400\s*\}/')
        ->and($lifecycle)->toMatch('/noncurrent_version_expiration \{\s*noncurrent_days\s*=\s*30\s*\}/')
        // Without it, every expired log leaves a delete marker behind for good.
        ->and($lifecycle)->toMatch('/expiration \{\s*expired_object_delete_marker\s*=\s*true\s*\}/');
});

it('keeps the bootstrap state, old versions and the state bucket settings from Formy roles', function () {
    $main = deployScopeBootstrap();
    $document = deployScopeBlock($main, 'data "aws_iam_policy_document" "tfstate_bucket"');

    expect(deployScopeStatement($document, 'DenyInsecureTransport'))->toContain('variable = "aws:SecureTransport"');

    $settings = deployScopeStatement($document, 'DenyFormyRolesBucketSettings');
    foreach (['s3:DeleteBucketPolicy', 's3:PutBucketPolicy', 's3:PutBucketVersioning', 's3:PutLifecycleConfiguration', 's3:DeleteBucket'] as $action) {
        expect($settings)->toContain("\"{$action}\"");
    }
    expect(deployScopeStatement($document, 'DenyFormyRolesVersionDeletes'))->toContain('"s3:DeleteObjectVersion"');

    $bootstrap = deployScopeStatement($document, 'DenyFormyRolesBootstrapStateWrites');
    expect($bootstrap)->toContain('"s3:PutObject"')
        ->and($bootstrap)->toContain('"${aws_s3_bucket.tfstate.arn}/bootstrap/*"');

    foreach (['DenyFormyRolesBucketSettings', 'DenyFormyRolesVersionDeletes', 'DenyFormyRolesBootstrapStateWrites'] as $sid) {
        expect(deployScopeStatement($document, $sid))->toContain('values   = ["arn:aws:iam::${var.aws_account_id}:role/formy*"]');
    }

    expect(deployScopeBlock($main, 'resource "aws_s3_bucket_policy" "tfstate"'))
        ->toContain('policy = data.aws_iam_policy_document.tfstate_bucket.json');
});
