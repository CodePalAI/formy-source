<?php

namespace App\Service\Mcp\Contracts;

use InvalidArgumentException;
use OutOfBoundsException;

/**
 * Reviewed coverage metadata. Loading this registry neither registers nor
 * authorizes a tool, and never instantiates a domain handler.
 */
final class OperationRegistry
{
    /** @var array<string, OperationContract> */
    private array $operations = [];

    /** @var array<string, list<string>> */
    private array $routes = [];

    private function __construct(private readonly array $manifest)
    {
        ContractData::keys($manifest, ['version', 'route_files', 'client_files', 'catalogs', 'rules', 'schemas', 'operations', 'client_gaps', 'client_dynamic_paths'], [], 'manifest');
        if ($manifest['version'] !== 1) {
            throw new InvalidArgumentException('Unsupported MCP operation manifest version.');
        }
        ContractData::paths($manifest['route_files'], 'manifest.route_files');
        ContractData::paths($manifest['client_files'], 'manifest.client_files');
        foreach (ContractData::object($manifest['catalogs'], 'manifest.catalogs') as $name => $paths) {
            ContractData::paths($paths, "catalog {$name}");
        }
        foreach (ContractData::object($manifest['rules'], 'manifest.rules') as $name => $rule) {
            $rule = ContractData::object($rule, "rule {$name}");
            ContractData::keys($rule, ['role', 'object', 'entitlements', 'sources'], [], "rule {$name}");
            foreach (['role', 'object', 'entitlements'] as $key) {
                ContractData::text($rule[$key], "rule {$name}.{$key}");
            }
            ContractData::paths($rule['sources'], "rule {$name}.sources");
        }
        $schemas = ContractData::object($manifest['schemas'], 'manifest.schemas');
        ContractData::keys($schemas, ['input', 'output'], [], 'manifest.schemas');
        foreach ($schemas as $direction => $profiles) {
            foreach (ContractData::object($profiles, "schemas.{$direction}") as $profile => $requirements) {
                ContractData::choice($profile, PlannedSchema::profiles($direction), "schemas.{$direction}.profile");
                ContractData::strings($requirements, "schemas.{$direction}.{$profile}");
            }
        }
        foreach (ContractData::list($manifest['operations'], 'manifest.operations') as $definition) {
            $definition = ContractData::object($definition, 'manifest.operations contract');
            $operation = OperationContract::fromArray($definition, $manifest['rules'], $manifest['schemas'], $manifest['catalogs']);
            if (isset($this->operations[$operation->id])) {
                throw new InvalidArgumentException("Duplicate operation ID [{$operation->id}]; version the contract rather than shadowing it.");
            }
            $this->operations[$operation->id] = $operation;
            foreach ($operation->routes as $route) {
                $this->routes[$route][] = $operation->id;
            }
        }
        ksort($this->operations);
        ksort($this->routes);
        $this->validateClientInventory();
    }

    public static function application(): self
    {
        return self::fromDirectory(base_path('resources/mcp'));
    }

    public static function fromDirectory(string $directory): self
    {
        $manifest = self::read($directory.'/registry.php');
        ContractData::keys($manifest, ['version', 'route_files', 'client_files', 'domain_files', 'client_gaps', 'client_dynamic_paths'], [], 'registry.php');
        $domainFiles = ContractData::strings($manifest['domain_files'], 'registry.domain_files');
        $actualFiles = array_map('basename', glob($directory.'/operations/*.php') ?: []);
        if (array_diff($actualFiles, $domainFiles) !== []) {
            throw new InvalidArgumentException('Uninventoried operation manifests ['.implode(', ', array_diff($actualFiles, $domainFiles)).']; add them to registry.domain_files.');
        }
        unset($manifest['domain_files']);
        foreach (['catalogs', 'rules', 'schemas'] as $name) {
            $manifest[$name] = self::read("{$directory}/{$name}.php");
        }
        $manifest['operations'] = [];
        foreach ($domainFiles as $file) {
            if (! preg_match('/^[a-z-]+\.php$/D', $file)) {
                throw new InvalidArgumentException("Invalid domain manifest filename [{$file}].");
            }
            $domain = self::read("{$directory}/operations/{$file}");
            ContractData::keys($domain, ['defaults', 'operations'], [], $file);
            ContractData::object($domain['defaults'], "{$file}.defaults");
            foreach (ContractData::list($domain['operations'], "{$file}.operations") as $operation) {
                $operation = ContractData::object($operation, "{$file}.operation");
                $definition = array_replace($domain['defaults'], $operation);
                $definition['sources'] = array_values(array_unique(array_merge(
                    ContractData::paths($domain['defaults']['sources'] ?? null, "{$file}.defaults.sources"),
                    array_key_exists('sources', $operation) ? ContractData::paths($operation['sources'], "{$file}.operation.sources") : [],
                )));
                $definition['semantics'] = array_replace(
                    ContractData::object($domain['defaults']['semantics'] ?? null, "{$file}.defaults.semantics"),
                    array_key_exists('semantics', $operation) ? ContractData::object($operation['semantics'], "{$file}.operation.semantics") : [],
                );
                $manifest['operations'][] = $definition;
            }
        }

        return self::fromArray($manifest);
    }

    public static function fromArray(array $manifest): self
    {
        return new self($manifest);
    }

    /** @return array<string, OperationContract> */
    public function all(): array
    {
        return $this->operations;
    }

    public function get(string $operationId): OperationContract
    {
        return $this->operations[$operationId] ?? throw new OutOfBoundsException("Unknown MCP operation [{$operationId}].");
    }

    /** @return list<OperationContract> */
    public function forRoute(string $method, string $uri): array
    {
        $key = strtoupper($method).' '.ltrim($uri, '/');

        return array_map(fn (string $id) => $this->get($id), $this->routes[$key] ?? []);
    }

    /** Expanded, serializable planning data; never a runtime tool catalog. */
    public function manifest(): array
    {
        return $this->manifest;
    }

    private function validateClientInventory(): void
    {
        $seen = [];
        foreach (ContractData::list($this->manifest['client_gaps'], 'manifest.client_gaps', true) as $gap) {
            $gap = ContractData::object($gap, 'client gap');
            ContractData::keys($gap, ['file', 'signature', 'operation', 'kind', 'reason'], [], 'client gap');
            ContractData::choice($gap['file'], $this->manifest['client_files'], 'client gap file');
            ContractData::text($gap['signature'], 'client gap signature');
            ContractData::text($gap['reason'], 'client gap reason');
            ContractData::choice($gap['kind'], ['unwired_wrapper', 'dead_non_customer_wrapper'], 'client gap kind');
            $operation = $this->get(ContractData::text($gap['operation'], 'client gap operation'));
            if (($gap['kind'] === 'dead_non_customer_wrapper') !== ($operation->classification === Classification::Excluded)
                || ! in_array($gap['file'], $operation->sources, true)) {
                throw new InvalidArgumentException("Client gap [{$gap['signature']}] must name its correctly classified operation and source.");
            }
            $key = $gap['file'].' '.$gap['signature'];
            if (isset($seen[$key])) {
                throw new InvalidArgumentException("Duplicate client gap [{$key}].");
            }
            $seen[$key] = true;
        }
        foreach (ContractData::object($this->manifest['client_dynamic_paths'], 'client_dynamic_paths', true) as $file => $mappings) {
            ContractData::choice($file, $this->manifest['client_files'], 'dynamic client file');
            foreach (ContractData::object($mappings, "dynamic paths {$file}") as $signature => $targets) {
                ContractData::text($signature, "dynamic path {$file}");
                ContractData::strings($targets, "dynamic targets {$file} {$signature}");
            }
        }
    }

    private static function read(string $path): array
    {
        if (! is_file($path)) {
            throw new InvalidArgumentException("Missing MCP manifest [{$path}].");
        }
        $data = require $path;
        if (! is_array($data)) {
            throw new InvalidArgumentException("MCP manifest [{$path}] must return an array.");
        }

        return $data;
    }
}
