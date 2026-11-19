<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpOAuthConfig;
use Illuminate\Contracts\Config\Repository;
use InvalidArgumentException;
use JsonException;

final readonly class McpOperationConfiguration
{
    private const MODULES = ['draft_authoring', 'form_lifecycle', 'submission_exports', 'cancellation'];

    public function __construct(private Repository $config)
    {
    }

    /** @return list<string> */
    public function modules(): array
    {
        $modules = $this->config->get('mcp.formy.operations.modules');
        if (is_string($modules)) {
            if (strlen($modules) > 256) {
                throw new InvalidArgumentException('MCP operation modules require a bounded explicit list.');
            }
            try {
                $modules = json_decode($modules, false, 4, JSON_THROW_ON_ERROR);
            } catch (JsonException) {
                throw new InvalidArgumentException('MCP operation modules must be a JSON list.');
            }
        }
        if (! is_array($modules) || ! array_is_list($modules) || count($modules) > count(self::MODULES)) {
            throw new InvalidArgumentException('MCP operation modules require a bounded explicit list.');
        }
        $seen = [];
        foreach ($modules as $module) {
            if (! is_string($module) || ! in_array($module, self::MODULES, true) || isset($seen[$module])) {
                throw new InvalidArgumentException('MCP operation modules must be distinct supported profiles.');
            }
            $seen[$module] = true;
        }
        if ($modules === ['cancellation']) {
            throw new InvalidArgumentException('MCP cancellation requires at least one explicit originating module.');
        }
        sort($modules);

        return $modules;
    }

    public function admissionsEnabled(): bool
    {
        $enabled = $this->config->get('mcp.formy.operations.admission_enabled');
        if (! is_bool($enabled) || ($enabled && $this->modules() === [])) {
            throw new InvalidArgumentException('MCP admission requires an explicit boolean and installed operation modules.');
        }

        return $enabled;
    }

    public function continuation(McpOAuthConfig $oauth): McpApprovalContinuation
    {
        $frontend = $this->config->get('app.front_url');
        if (! is_string($frontend)) {
            throw new InvalidArgumentException('MCP operations require a configured frontend URL.');
        }

        return new McpApprovalContinuation($frontend, $oauth->browserOrigin(), static fn (): int => now()->timestamp);
    }

    public function signature(): string
    {
        $modules = $this->modules();
        $exports = in_array('submission_exports', $modules, true);
        $disk = $exports ? $this->config->get('mcp.formy.artifacts.disk') : null;

        return hash('sha256', json_encode([
            'modules' => $modules,
            'frontend' => $this->config->get('app.front_url'),
            'consent' => $this->config->get('mcp.formy.oauth.consent_url'),
            'response_bytes' => $this->config->get('mcp.formy.runtime.max_response_bytes'),
            'export_limits' => $exports ? $this->config->get('mcp.formy.artifacts.limits') : null,
            'disk' => $disk,
            'filesystem' => is_string($disk) ? $this->config->get('filesystems.disks.'.$disk) : null,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    }
}
