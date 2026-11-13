<?php

// The access logs of the site distribution, the assets distribution and the
// shared ALB (infra/terraform/edge_access_logs.tf, infra/README.md "Edge
// access logs"). They hold visitors' addresses and full request URLs, so these
// tests pin what keeps them private and short-lived, and that each hop keeps
// writing.

function edgeAccessLogsTerraform(): string
{
    $path = dirname(__DIR__, 3).'/infra/terraform/edge_access_logs.tf';

    expect(is_file($path))->toBeTrue();

    return file_get_contents($path);
}

function edgeAccessLogsBlock(string $contents, string $header): string
{
    $pattern = '/^'.preg_quote($header, '/').' \{\n(.*?)\n\}/ms';

    expect(preg_match($pattern, $contents, $match))->toBe(1, "{$header} is missing");

    return $match[1];
}

it('keeps the log bucket private, encrypted and without ACLs', function () {
    $terraform = edgeAccessLogsTerraform();

    $block = edgeAccessLogsBlock($terraform, 'resource "aws_s3_bucket_public_access_block" "edge_access_logs"');
    foreach (['block_public_acls', 'block_public_policy', 'ignore_public_acls', 'restrict_public_buckets'] as $setting) {
        expect($block)->toMatch('/^\s*'.$setting.'\s*=\s*true\s*$/m');
    }

    expect(edgeAccessLogsBlock($terraform, 'resource "aws_s3_bucket_ownership_controls" "edge_access_logs"'))
        ->toMatch('/object_ownership\s*=\s*"BucketOwnerEnforced"/');

    // SSE-S3 is the only encryption ALB access logs accept.
    expect(edgeAccessLogsBlock($terraform, 'resource "aws_s3_bucket_server_side_encryption_configuration" "edge_access_logs"'))
        ->toMatch('/sse_algorithm\s*=\s*"AES256"/');

    $policy = edgeAccessLogsBlock($terraform, 'data "aws_iam_policy_document" "edge_access_logs"');
    preg_match_all('/effect\s*=\s*"(Allow|Deny)"/', $policy, $effects);
    preg_match_all('/identifiers\s*=\s*\[([^\]]*)\]/', $policy, $identifiers);
    expect($effects[1])->toBe(['Allow', 'Allow', 'Allow', 'Deny'])
        ->and(array_map('trim', $identifiers[1]))->toBe([
            '"logdelivery.elasticloadbalancing.amazonaws.com"',
            '"delivery.logs.amazonaws.com"',
            '"delivery.logs.amazonaws.com"',
            '"*"',
        ])
        ->and($policy)->toContain('aws:SecureTransport')
        // ELB's aws:SourceArn is not the ALB's ARN, so a pattern naming the
        // ALB refuses its write; only AWS's documented form lets it through.
        ->and($policy)->toContain('"arn:aws:elasticloadbalancing:${var.region}:${local.account_id}:loadbalancer/*"')
        ->and($policy)->not->toMatch('#values\s*=\s*\[[^\]]*loadbalancer/app/#')
        ->and($policy)->toContain('delivery-source:${local.site_cdn_log_delivery_source_name}')
        ->and($policy)->toContain('delivery-source:${local.assets_cdn_log_delivery_source_name}')
        // Each CloudFront delivery may write under its own prefix only.
        ->and($policy)->toContain('resources = ["${aws_s3_bucket.edge_access_logs.arn}/${local.site_cdn_access_logs_prefix}/*"]')
        ->and($policy)->toContain('resources = ["${aws_s3_bucket.edge_access_logs.arn}/${local.assets_cdn_access_logs_prefix}/*"]')
        ->and($policy)->not->toMatch('/actions\s*=\s*\[[^\]]*"s3:(Get|List|Delete)/');
});

it('deletes every log after 30 days', function () {
    $lifecycle = edgeAccessLogsBlock(edgeAccessLogsTerraform(), 'resource "aws_s3_bucket_lifecycle_configuration" "edge_access_logs"');

    expect($lifecycle)->toMatch('/status\s*=\s*"Enabled"/')
        ->and($lifecycle)->toMatch('/filter \{\}/')
        ->and($lifecycle)->toMatch('/expiration \{\s*days\s*=\s*30\s*\}/');

    expect(edgeAccessLogsTerraform())->not->toContain('aws_s3_bucket_versioning');
});

it('has the site distribution write to it, and the ALB only behind a switch of its own that is off', function () {
    $alb = file_get_contents(dirname(__DIR__, 3).'/infra/terraform/alb.tf');

    expect(preg_match('/^resource "aws_lb" "this" \{\n(.*?)\n\}/ms', $alb, $match))->toBe(1);
    // var.alb_access_logs_enabled switches the ALB's delivery; while it is off
    // the ALB has no access_logs block at all, as before logging existed.
    expect($match[1])->toMatch('/dynamic "access_logs" \{\s*for_each\s*=\s*var\.alb_access_logs_enabled \? \[true\] : \[\]\s*content \{\s*bucket\s*=\s*aws_s3_bucket\.edge_access_logs\.id\s*prefix\s*=\s*local\.alb_access_logs_prefix\s*enabled\s*=\s*true\s*\}/')
        ->and($match[1])->not->toMatch('/^\s*access_logs \{/m')
        // ELB's test write comes the moment logging is on, so it waits for
        // a changed policy to be in force.
        ->and($match[1])->toMatch('/^\s*depends_on\s*=\s*\[terraform_data\.edge_access_logs_policy_propagation\]$/m');

    $variables = file_get_contents(dirname(__DIR__, 3).'/infra/terraform/variables.tf');
    // CloudFront's on: only formy.co.il and www reach the site distribution.
    expect(preg_match('/^variable "site_cdn_access_logs_enabled" \{\n(.*?)\n\}/ms', $variables, $cdnFlag))->toBe(1)
        ->and($cdnFlag[1])->toMatch('/^\s*default\s*=\s*true$/m');
    // The ALB's off: it also serves CodePal's hosts, and an ALB logs every
    // request's full URL or none.
    expect(preg_match('/^variable "alb_access_logs_enabled" \{\n(.*?)\n\}/ms', $variables, $albFlag))->toBe(1)
        ->and($albFlag[1])->toMatch('/^\s*default\s*=\s*false$/m');
    expect($variables)->not->toContain('variable "edge_access_logs_enabled"');

    $propagation = edgeAccessLogsBlock(edgeAccessLogsTerraform(), 'resource "terraform_data" "edge_access_logs_policy_propagation"');
    expect($propagation)->toMatch('/triggers_replace\s*=\s*\[sha256\(aws_s3_bucket_policy\.edge_access_logs\.policy\)\]/')
        ->and($propagation)->toMatch('/command\s*=\s*"sleep 30"/');

    $source = edgeAccessLogsBlock(edgeAccessLogsTerraform(), 'resource "aws_cloudwatch_log_delivery_source" "site_cdn"');
    expect($source)->toContain('aws_cloudfront_distribution.site[0].arn')
        ->and($source)->toMatch('/log_type\s*=\s*"ACCESS_LOGS"/')
        ->and($source)->toMatch('/count\s*=\s*var\.site_cdn_enabled && var\.site_cdn_access_logs_enabled \? 1 : 0/');
    expect(edgeAccessLogsBlock(edgeAccessLogsTerraform(), 'resource "aws_cloudwatch_log_delivery" "site_cdn"'))
        ->toMatch('/count\s*=\s*var\.site_cdn_enabled && var\.site_cdn_access_logs_enabled \? 1 : 0/');

    $delivery = edgeAccessLogsBlock(edgeAccessLogsTerraform(), 'resource "aws_cloudwatch_log_delivery" "site_cdn"');
    expect($delivery)->toMatch('/^\s*record_fields\s*=\s*local\.cloudfront_access_log_fields$/m')
        ->and($delivery)->toMatch('/^\s*depends_on\s*=\s*\[terraform_data\.edge_access_logs_policy_propagation\]$/m');
});

it('records no query string, Referer or cookie from either distribution', function () {
    // They can carry prefill values or one-time tokens, and do not help tell
    // where a request failed.
    $locals = edgeAccessLogsBlock(edgeAccessLogsTerraform(), 'locals');

    expect(preg_match('/cloudfront_access_log_fields = \[(.*?)\n  \]/s', $locals, $fields))->toBe(1)
        ->and($fields[1])->toContain('"c-ip"')
        ->and($fields[1])->toContain('"x-edge-detailed-result-type"');
    foreach (['cs-uri-query', 'cs(Referer)', 'cs(Cookie)'] as $field) {
        expect($fields[1])->not->toContain('"'.$field.'"');
    }
    // No delivery lists fields of its own.
    expect(edgeAccessLogsTerraform())->not->toMatch('/record_fields\s*=\s*\[/');
});

it('has the assets distribution write to it under a prefix of its own', function () {
    // FORMY-PHP-35: the build files a public form runs fail, or never finish,
    // on one network, and only this log shows what happened to each.
    $terraform = edgeAccessLogsTerraform();

    $source = edgeAccessLogsBlock($terraform, 'resource "aws_cloudwatch_log_delivery_source" "assets_cdn"');
    expect($source)->toContain('aws_cloudfront_distribution.assets[0].arn')
        ->and($source)->toMatch('/log_type\s*=\s*"ACCESS_LOGS"/')
        ->and($source)->toMatch('/name\s*=\s*local\.assets_cdn_log_delivery_source_name/')
        ->and($source)->toMatch('/count\s*=\s*var\.assets_cdn_enabled && var\.assets_cdn_access_logs_enabled \? 1 : 0/');

    expect(edgeAccessLogsBlock($terraform, 'resource "aws_cloudwatch_log_delivery_destination" "assets_cdn"'))
        ->toContain('destination_resource_arn = "${aws_s3_bucket.edge_access_logs.arn}/${local.assets_cdn_access_logs_prefix}"');

    $delivery = edgeAccessLogsBlock($terraform, 'resource "aws_cloudwatch_log_delivery" "assets_cdn"');
    expect($delivery)->toMatch('/count\s*=\s*var\.assets_cdn_enabled && var\.assets_cdn_access_logs_enabled \? 1 : 0/')
        ->and($delivery)->toMatch('/^\s*record_fields\s*=\s*local\.cloudfront_access_log_fields$/m')
        ->and($delivery)->toMatch('/^\s*depends_on\s*=\s*\[terraform_data\.edge_access_logs_policy_propagation\]$/m');

    expect(edgeAccessLogsBlock($terraform, 'locals'))
        ->toMatch('/assets_cdn_access_logs_prefix\s*=\s*"assets-cdn"/')
        ->toMatch('/site_cdn_access_logs_prefix\s*=\s*"cloudfront"/');

    $variables = file_get_contents(dirname(__DIR__, 3).'/infra/terraform/variables.tf');
    expect(preg_match('/^variable "assets_cdn_access_logs_enabled" \{\n(.*?)\n\}/ms', $variables, $flag))->toBe(1)
        ->and($flag[1])->toMatch('/^\s*default\s*=\s*true$/m');
});
