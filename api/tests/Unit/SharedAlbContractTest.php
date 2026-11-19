<?php

// formy-alb, its security group, the VPC and the NAT address are shared with
// CodePal. CodePal's Terraform finds them by name, tag and port, owns listener
// rules at priorities 1-39 (5, 10, 11 and 30 on :443, 20 on :80) and attaches a
// non-default *.codepal.ai certificate to :443 (infra/terraform/alb.tf). These
// tests pin Formy's side of that contract.

function sharedAlbTerraform(): array
{
    $files = glob(dirname(__DIR__, 3).'/infra/terraform/*.tf');

    expect($files)->not->toBeEmpty();

    return array_combine(array_map('basename', $files), array_map('file_get_contents', $files));
}

function sharedAlbResource(string $type, string $name): string
{
    $pattern = '/^resource "'.preg_quote($type, '/').'" "'.preg_quote($name, '/').'" \{\n(.*?)\n\}/ms';

    foreach (sharedAlbTerraform() as $contents) {
        if (preg_match($pattern, $contents, $match) === 1) {
            return $match[1];
        }
    }

    throw new RuntimeException("{$type}.{$name} is not declared in infra/terraform");
}

it('keeps every Formy listener rule out of the priorities reserved for CodePal', function () {
    $priorities = [];

    foreach (sharedAlbTerraform() as $file => $contents) {
        preg_match_all('/resource "aws_lb_listener_rule" "([^"]+)" \{(.*?)\n\}/s', $contents, $rules, PREG_SET_ORDER);

        foreach ($rules as [, $name, $body]) {
            expect(preg_match('/^\s*priority\s*=\s*(\d+)\s*$/m', $body, $priority))
                ->toBe(1, "{$file}: {$name} must declare a literal priority");
            $priorities[$name] = (int) $priority[1];
        }
    }

    expect($priorities)->not->toBeEmpty();

    foreach ($priorities as $name => $priority) {
        expect($priority)->toBeGreaterThanOrEqual(40, "{$name} uses a priority reserved for CodePal");
    }
});

it('leaves the certificates on the :443 listener beyond its default to CodePal', function () {
    // Owning any of them would make Formy manage the :443 certificate list and
    // remove CodePal's certificate on the next apply.
    $offenders = array_keys(array_filter(
        sharedAlbTerraform(),
        fn (string $contents) => preg_match('/^resource "aws_lb_listener_certificate"/m', $contents) === 1,
    ));

    expect($offenders)->toBe([]);

    expect(preg_match_all('/^\s*certificate_arn\s*=/m', sharedAlbResource('aws_lb_listener', 'https')))->toBe(1);
});

it('keeps the names, tags and ports CodePal looks the shared network up by', function () {
    expect(sharedAlbTerraform()['locals.tf'])->toMatch('/^\s*name\s*=\s*"formy"\s*$/m');

    $expectations = [
        ['aws_vpc', 'this', '/^\s*tags\s*=\s*\{\s*Name\s*=\s*"\$\{local\.name\}-vpc"\s*\}\s*$/m'],
        ['aws_subnet', 'public', '/\bTier\s*=\s*"public"/'],
        ['aws_subnet', 'private', '/\bTier\s*=\s*"private"/'],
        ['aws_lb', 'this', '/^\s*name\s*=\s*"\$\{local\.name\}-alb"\s*$/m'],
        ['aws_lb', 'this', '/^\s*security_groups\s*=\s*\[aws_security_group\.alb\.id\]\s*$/m'],
        // Changing the name or description replaces the group, and CodePal's
        // task security group references it by ID.
        ['aws_security_group', 'alb', '/^\s*name\s*=\s*"\$\{local\.name\}-alb"\s*$/m'],
        ['aws_security_group', 'alb', '/^\s*description\s*=\s*"Public ALB ingress"\s*$/m'],
        ['aws_lb_listener', 'https', '/^\s*port\s*=\s*443\s*$/m'],
        ['aws_lb_listener', 'http', '/^\s*port\s*=\s*80\s*$/m'],
    ];

    foreach ($expectations as [$type, $name, $pattern]) {
        expect(sharedAlbResource($type, $name))->toMatch($pattern);
    }
});

it('keeps the NAT address third parties allowlist from being released by a plan', function () {
    expect(sharedAlbResource('aws_eip', 'nat'))->toMatch('/lifecycle\s*\{\s*prevent_destroy\s*=\s*true\s*\}/');
});

it('keeps a plan from destroying or replacing the load balancer or its listeners', function () {
    // A new ALB has a new DNS name, and a new listener comes without CodePal's
    // rules and certificate: either would cut CodePal off.
    foreach ([['aws_lb', 'this'], ['aws_lb_listener', 'http'], ['aws_lb_listener', 'https']] as [$type, $name]) {
        expect(sharedAlbResource($type, $name))
            ->toMatch('/^  lifecycle\s*\{\s*prevent_destroy\s*=\s*true\s*\}/m', "{$type}.{$name} must carry prevent_destroy");
    }
});
