<?php

use App\Http\Middleware\TrustProxies;

// infra/terraform/site_cdn.tf puts CloudFront in front of the shared ALB for
// formy.co.il and www (issue #105). These pin the properties that keep it
// safe and deployable; infra/README.md "Site CDN" has the reasons.

function siteCdnTerraform(string $file): string
{
    return file_get_contents(dirname(__DIR__, 3).'/infra/terraform/'.$file);
}

it('sends the origin secret over HTTPS only', function () {
    // Plain HTTP to the ALB would put the secret on the wire in the clear, and
    // with it anyone could make the API trust a forged X-Forwarded-For.
    $cdn = siteCdnTerraform('site_cdn.tf');

    expect($cdn)
        ->toMatch('/origin_protocol_policy\s*=\s*"https-only"/')
        ->toMatch('/viewer_protocol_policy\s*=\s*"redirect-to-https"/')
        ->not->toContain('match-viewer')
        ->not->toContain('"allow-all"');
});

it('names the origin secret header the way TrustProxies reads it', function () {
    expect(siteCdnTerraform('site_cdn.tf'))
        ->toMatch('/custom_header\s*\{\s*name\s*=\s*"'.preg_quote(TrustProxies::EDGE_SECRET_HEADER, '/').'"/');
});

it('gives the origin secret to the web tier only, by a reference known at plan time', function () {
    // An ARN Terraform only learns at apply left the task definitions unknown
    // at plan time, and deploy-prod's checks refused the release. The queue
    // task definition must not read it at all: the native-entitlement seal
    // gate runs the planned queue definition before apply, when the parameter
    // may not exist yet.
    $common = siteCdnTerraform('service_common.tf');

    expect(siteCdnTerraform('site_cdn.tf'))
        ->toContain('site_cdn_origin_secret_parameter_arn = "arn:aws:ssm:${var.region}:${local.account_id}:parameter${local.site_cdn_origin_secret_parameter}"');
    expect($common)
        ->toContain('{ name = "FORMY_EDGE_PROXY_SECRET", valueFrom = local.site_cdn_origin_secret_parameter_arn }')
        ->toContain('api_secrets_web = concat(local.api_secrets, local.site_cdn_api_secrets)');
    expect(preg_match('/\n  api_secrets = concat\((.*?)\n  \)/s', $common, $apiSecrets))->toBe(1)
        ->and($apiSecrets[1])->not->toContain('site_cdn');

    expect(siteCdnTerraform('service_api.tf'))->toMatch('/secrets\s*=\s*local\.api_secrets_web\b/');
    foreach (['service_queue.tf', 'scheduler.tf'] as $file) {
        expect(siteCdnTerraform($file))->not->toContain('api_secrets_web');
    }

    expect(siteCdnTerraform('ecs.tf'))
        ->toContain('for_each = aws_ssm_parameter.site_cdn_origin_secret')
        ->toContain('actions   = ["ssm:GetParameters"]');
});

it('serves only Formy\'s own hostnames and leaves the ALB alone', function () {
    $cdn = siteCdnTerraform('site_cdn.tf');

    expect($cdn)
        ->toContain('aliases         = [var.domain_name, "www.${var.domain_name}"]')
        ->toContain('domain_name = aws_lb.this.dns_name')
        ->not->toMatch('/resource "aws_lb(_listener|_listener_rule|_listener_certificate)?"/');
});
