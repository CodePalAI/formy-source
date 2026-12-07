<?php

function productionSource(string $path): string
{
    $contents = file_get_contents(dirname(__DIR__, 3).'/'.$path);

    expect($contents)->toBeString();

    return $contents;
}

it('injects the production MCP authority, reviewed clients, modules and kill switches into every Laravel task', function () {
    $common = productionSource('infra/terraform/service_common.tf');

    expect($common)
        ->toContain('mcp-client-profiles.json')
        ->toContain('FORMY_MCP_ENABLED')
        ->toContain('FORMY_MCP_OAUTH_ENABLED')
        ->toContain('FORMY_MCP_OAUTH_ISSUANCE_ENABLED')
        ->toContain('FORMY_MCP_OAUTH_REGISTRATION_ENABLED')
        ->toContain('FORMY_MCP_OPERATION_ADMISSION_ENABLED')
        ->toContain('FORMY_MCP_ARTIFACTS_ENABLED')
        // Only from the committed default: the seal gate stops a deploy that would change it.
        ->toContain('{ name = "FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION", value = tostring(var.native_entitlement_authority_generation) }')
        ->toContain('"draft_authoring"')
        ->toContain('"form_lifecycle"')
        ->toContain('"submission_exports"')
        ->toContain('"cancellation"')
        ->toContain('FORMY_MCP_PRIVATE_KEY')
        ->toContain('FORMY_MCP_PUBLIC_KEY')
        ->toContain('FORMY_MCP_ENCRYPTION_KEY')
        ->toContain('FORMY_MCP_CURSOR_KEY');

    expect($common)->toContain('{ name = "FORMY_MCP_ALLOWED_ORIGINS", value = local.mcp_allowed_origins }');
    expect(preg_match('/mcp_allowed_origins\s*=\s*jsonencode\((\[[^\]]*\])\)/', $common, $origins))->toBe(1);
    $policy = new \App\Service\Mcp\Transport\McpTransportPolicy(json_decode($origins[1], true, 4, JSON_THROW_ON_ERROR));
    expect($policy->allowsOrigin('https://claude.ai'))->toBeTrue()
        ->and($policy->allowsOrigin('https://chatgpt.com'))->toBeTrue()
        ->and($policy->allowsOrigin('https://claude.ai.attacker.example'))->toBeFalse()
        ->and($policy->allowsOrigin('http://claude.ai'))->toBeFalse();

    $client = productionSource('infra/terraform/service_client.tf');
    expect($client)
        ->toContain('NUXT_PUBLIC_MCP_ENABLED')
        ->toContain('NUXT_PUBLIC_MCP_APPROVALS_ENABLED')
        ->toContain('NUXT_PUBLIC_MCP_RESOURCE')
        ->toContain('NUXT_PUBLIC_MCP_ISSUER');
});

it('uses dedicated generated MCP credentials and shared encrypted private artifact storage', function () {
    $secrets = productionSource('infra/terraform/secrets.tf');
    expect($secrets)
        ->toContain('tls_private_key" "mcp_oauth')
        ->toContain('rsa_bits  = 3072')
        ->toContain('random_password" "mcp_oauth_encryption')
        ->toContain('random_bytes" "mcp_cursor_key')
        ->toContain('"base64:${random_bytes.mcp_cursor_key.base64}"')
        ->not->toContain('random_id"')
        ->toContain('/prod/mcp-credentials');

    $mcp = productionSource('infra/terraform/mcp.tf');
    expect($mcp)
        ->toContain('aws_efs_file_system" "mcp_artifacts')
        ->toContain('encrypted        = true')
        ->toContain('permissions = "0700"');

    foreach (['service_api.tf', 'service_queue.tf', 'scheduler.tf'] as $task) {
        expect(productionSource('infra/terraform/'.$task))
            ->toContain('containerPath = "/usr/share/nginx/html/storage/mcp-private"')
            ->toContain('transit_encryption = "ENABLED"')
            ->toContain('access_point_id = aws_efs_access_point.mcp_artifacts.id');
    }
});

it('prioritizes MCP effects and never widens the private artifact permissions at container startup', function () {
    // MCP effects first; no-signup conversions (`ai-guest`) after every
    // author's work.
    expect(productionSource('infra/terraform/service_queue.tf'))
        ->toContain('"--queue=mcp-effects,default,ai-guest"');

    $entrypoint = productionSource('docker/php-fpm-entrypoint');
    expect($entrypoint)
        ->toContain("! -name mcp-private")
        ->toContain('find "$mcp_private_path" -type d -exec chmod 700 {} +')
        ->toContain('find "$mcp_private_path" -type f -exec chmod 600 {} +')
        ->toMatch('/MCP private storage ownership could not be secured\."\n\s+exit 1\n/');
});

it('initializes the issuer policy before production MCP smoke checks', function () {
    $workflow = productionSource('.github/workflows/deploy-prod.yml');

    expect($workflow)
        ->toContain('name: Activate MCP OAuth policy')
        ->toContain('"mcp:oauth-policy","initialize-empty","--no-interaction"')
        ->toContain('/.well-known/oauth-authorization-server')
        ->toContain('/.well-known/oauth-protected-resource/mcp')
        ->toContain('https://formy.co.il/mcp')
        ->toContain('https://formy.co.il/settings/mcp');

    $job = function (string $name) use ($workflow): string {
        $start = strpos($workflow, "\n  {$name}:\n");
        expect($start)->toBeInt($name);
        $rest = substr($workflow, $start + 1);

        return preg_match('/\n  [a-z][a-z0-9-]*:\n/', $rest, $next, PREG_OFFSET_CAPTURE) ? substr($rest, 0, $next[0][1]) : $rest;
    };

    // The policy follows the web services, not the workers: after the first
    // activation initialize-empty only checks the stored policy, and the old
    // workers take the new api's mcp-effects jobs during every roll anyway.
    // The MCP checks follow the policy, and the website checks never wait for it.
    expect($job('activate-mcp'))->toContain("    needs: [terraform, wait-web]\n")
        ->toContain("needs.wait-web.result == 'success' }}")
        ->not->toContain('wait-workers')
        ->and($job('smoke-mcp'))->toContain('    needs: activate-mcp')
        ->toContain('/.well-known/oauth-protected-resource/mcp')
        ->toContain('https://formy.co.il/settings/mcp')
        ->and($job('smoke'))->toContain("    needs: [terraform, wait-web]\n")
        ->not->toContain('oauth-protected-resource')
        ->not->toContain('formy.co.il/mcp');
});
