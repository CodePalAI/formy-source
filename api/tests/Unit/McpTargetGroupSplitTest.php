<?php

// The ALB sends the MCP surface to a target group of its own on the same api
// tasks (docs/development/mcp-production-operations.mdx, "Capacity and
// latency"), so MCP calls cannot set the web latency alarm's median and MCP
// has an alarm of its own. tests/Feature/Config/PhpFpmWebPoolTimeoutTest.php
// pins the [mcp] PHP-FPM pool that nginx sends the same paths to.

function mcpSplitTerraformResource(string $type, string $name): string
{
    $pattern = '/^resource "'.preg_quote($type, '/').'" "'.preg_quote($name, '/').'" \{\n(.*?)\n\}/ms';

    foreach (glob(dirname(__DIR__, 3).'/infra/terraform/*.tf') as $file) {
        if (preg_match($pattern, file_get_contents($file), $match) === 1) {
            return $match[1];
        }
    }

    throw new RuntimeException("{$type}.{$name} is not declared in infra/terraform");
}

function mcpSplitRulePriority(string $name): int
{
    preg_match('/^\s*priority\s*=\s*(\d+)\s*$/m', mcpSplitTerraformResource('aws_lb_listener_rule', $name), $priority);

    return (int) $priority[1];
}

function mcpSplitRuleTargets(string $name): array
{
    preg_match_all('/target_group_arn\s*=\s*aws_lb_target_group\.(\w+)\.arn/', mcpSplitTerraformResource('aws_lb_listener_rule', $name), $targets);

    return $targets[1];
}

it('sends the whole MCP surface to its own target group and the rest of the API to the web one', function () {
    foreach (['mcp_browser_paths', 'mcp_paths', 'mcp_resource_metadata_paths'] as $rule) {
        expect(mcpSplitRuleTargets($rule))->toBe(['api_mcp'], "{$rule} must forward to api_mcp");
    }

    foreach (['api_paths', 'api_paths_extra'] as $rule) {
        expect(mcpSplitRuleTargets($rule))->toBe(['api'], "{$rule} must forward to api");
    }

    $browser = mcpSplitTerraformResource('aws_lb_listener_rule', 'mcp_browser_paths');
    expect($browser)->toContain('"/api/mcp"')->toContain('"/api/mcp/*"');

    // Ahead of /api/*, and never on 90, which a writer drain's maintenance
    // rule takes (and which must still win over /api/mcp/*).
    expect(mcpSplitRulePriority('mcp_browser_paths'))
        ->toBeLessThan(mcpSplitRulePriority('api_paths'))
        ->toBeGreaterThan(90);

    $resource = mcpSplitTerraformResource('aws_lb_listener_rule', 'mcp_paths');
    expect($resource)->toContain('"/mcp"')->toContain('"/mcp/*"');
});

it('registers the api tasks in both target groups, attached before the service and switched after its rollout', function () {
    $service = mcpSplitTerraformResource('aws_ecs_service', 'api');

    preg_match_all('/load_balancer \{\s*target_group_arn\s*=\s*aws_lb_target_group\.(\w+)\.arn\s*container_name\s*=\s*"api"\s*container_port\s*=\s*80\s*\}/', $service, $groups);
    expect($groups[1])->toBe(['api', 'api_mcp']);

    // ECS rejects a target group no listener rule forwards to.
    expect($service)->toMatch('/depends_on = \[[^\]]*aws_lb_listener_rule\.mcp_browser_paths,/s');

    // /mcp moves only once tasks are registered in api_mcp.
    foreach (['mcp_paths', 'mcp_resource_metadata_paths'] as $rule) {
        expect(mcpSplitTerraformResource('aws_lb_listener_rule', $rule))
            ->toContain('depends_on = [terraform_data.api_rollout]');
    }

    $group = mcpSplitTerraformResource('aws_lb_target_group', 'api_mcp');
    expect($group)->toMatch('/^\s*name\s*=\s*"\$\{local\.name\}-api-mcp"\s*$/m')
        ->toMatch('/^\s*path\s*=\s*"\/api\/healthcheck"\s*$/m');
});

function mcpSplitAlarmQueries(string $alarm): array
{
    preg_match_all('/metric_query \{\s*id\s*=\s*"(\w+)"(.*?)\n  \}/s', mcpSplitTerraformResource('aws_cloudwatch_metric_alarm', $alarm), $queries, PREG_SET_ORDER);

    return array_combine(array_column($queries, 1), array_column($queries, 2));
}

it('alarms on web latency and MCP latency separately, each judging only busy buckets', function () {
    $web = mcpSplitAlarmQueries('api_latency_high');
    expect($web['median'])->toMatch('/TargetGroup\s*=\s*aws_lb_target_group\.api\.arn_suffix/')
        ->and($web['requests'])->toMatch('/TargetGroup\s*=\s*aws_lb_target_group\.api\.arn_suffix/');
    expect(mcpSplitTerraformResource('aws_cloudwatch_metric_alarm', 'api_latency_high'))
        ->toContain('formy-api-mcp-latency-high')
        ->toMatch('/^\s*threshold\s*=\s*1\s*$/m');

    $resource = mcpSplitTerraformResource('aws_cloudwatch_metric_alarm', 'api_mcp_latency_high');
    expect($resource)->toMatch('/^\s*alarm_name\s*=\s*"\$\{local\.name\}-api-mcp-latency-high"\s*$/m')
        ->toMatch('/^\s*threshold\s*=\s*3\s*$/m')
        ->toMatch('/^\s*evaluation_periods\s*=\s*3\s*$/m')
        ->toContain('treat_missing_data  = "notBreaching"')
        ->toContain('alarm_actions       = local.cost_alert_actions');

    $mcp = mcpSplitAlarmQueries('api_mcp_latency_high');
    expect(array_keys($mcp))->toBe(['latency', 'median', 'requests']);
    expect($mcp['latency'])->toContain('expression  = "IF(FILL(requests, 0) >= 5, median, 0)"')
        ->toContain('return_data = true');
    expect($mcp['median'])->toContain('metric_name = "TargetResponseTime"')
        ->toContain('period      = 300')
        ->toContain('stat        = "p50"')
        ->toMatch('/TargetGroup\s*=\s*aws_lb_target_group\.api_mcp\.arn_suffix/');
    expect($mcp['requests'])->toContain('metric_name = "RequestCount"')
        ->toContain('stat        = "Sum"')
        ->toMatch('/TargetGroup\s*=\s*aws_lb_target_group\.api_mcp\.arn_suffix/');

    // MCP's 5xx and connection errors still count where they did before the split.
    foreach (['api_5xx', 'target_connection_errors'] as $alarm) {
        expect(mcpSplitTerraformResource('aws_cloudwatch_metric_alarm', $alarm))
            ->toMatch('/TargetGroup\s*=\s*aws_lb_target_group\.api\.arn_suffix/')
            ->toMatch('/TargetGroup\s*=\s*aws_lb_target_group\.api_mcp\.arn_suffix/');
    }
});
