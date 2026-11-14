<?php

namespace App\Service\Mcp\Contracts;

use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use RuntimeException;
use FilesystemIterator;

final class CoverageInspector
{
    public function __construct(private readonly OperationRegistry $registry)
    {
    }

    /** @param list<string> $actual @return list<string> */
    public function routeErrors(array $actual): array
    {
        $classified = [];
        foreach ($this->registry->all() as $operation) {
            foreach ($operation->routes as $route) {
                $classified[$route][] = $operation->id;
            }
        }
        $errors = [];
        foreach (array_diff($actual, array_keys($classified)) as $route) {
            $errors[] = "Unclassified route [{$route}]. Add a reviewed customer operation or exact justified exclusion in resources/mcp/operations.";
        }
        foreach (array_diff(array_keys($classified), $actual) as $route) {
            $errors[] = "Missing source route [{$route}] referenced by ".implode(', ', $classified[$route]).'. Review the operation and client gaps; do not leave a phantom endpoint.';
        }

        return $errors;
    }

    /** @return list<string> */
    public function sourceErrors(string $root): array
    {
        $root = realpath($root) ?: throw new RuntimeException("Missing repository root [{$root}].");
        $manifest = $this->registry->manifest();
        $errors = [];
        $references = [];
        foreach (['route_files', 'client_files'] as $key) {
            foreach ($manifest[$key] as $path) {
                $references[$path][] = $key;
            }
        }
        foreach ($manifest['catalogs'] as $catalog => $paths) {
            foreach ($paths as $path) {
                $references[$path][] = "catalog {$catalog}";
            }
        }
        foreach ($manifest['rules'] as $rule => $definition) {
            foreach ($definition['sources'] as $path) {
                $references[$path][] = "rule {$rule}";
            }
        }
        $documentation = [];
        foreach ($this->registry->all() as $operation) {
            foreach ($operation->sources as $path) {
                $references[$path][] = $operation->id;
            }
            [$path, $anchor] = explode('#', $operation->documentation, 2);
            $references[$path][] = $operation->id;
            $documentation[$path][$anchor] = true;
        }
        foreach ($references as $path => $owners) {
            $resolved = realpath($root.'/'.$path);
            if ($resolved === false || ! str_starts_with($resolved, $root.'/') || ! is_file($resolved)) {
                $errors[] = "Missing or out-of-tree source [{$path}] referenced by ".implode(', ', array_unique($owners)).'.';
                continue;
            }
            if (isset($documentation[$path])) {
                $content = self::read($resolved);
                foreach (array_keys($documentation[$path]) as $anchor) {
                    preg_match_all('/^##+ (.+)$/m', $content, $headings);
                    $anchors = array_map(fn (string $heading) => trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($heading)), '-'), $headings[1]);
                    if (! in_array($anchor, $anchors, true)) {
                        $errors[] = "Missing documentation anchor [{$path}#{$anchor}].";
                    }
                }
            }
        }

        $routeFiles = array_values(array_diff(
            self::files($root, 'api/routes', ['php']),
            ['api/routes/channels.php', 'api/routes/console.php'],
        ));
        $clientFiles = self::files($root, 'client/api', ['js', 'ts', 'mjs']);
        foreach (['route_files' => $routeFiles, 'client_files' => $clientFiles] as $key => $actual) {
            foreach (array_diff($actual, $manifest[$key]) as $path) {
                $errors[] = "Uninventoried {$key} source [{$path}]. Review and list it in resources/mcp/registry.php.";
            }
            foreach (array_diff($manifest[$key], $actual) as $path) {
                $errors[] = "Stale {$key} source [{$path}]. Remove or repair its inventory and references.";
            }
        }

        return $errors;
    }

    /** @return array<string, list<array{signature: string, line: int}>> */
    public function clientInventory(string $root): array
    {
        $inventory = [];
        foreach ($this->registry->manifest()['client_files'] as $file) {
            $inventory[$file] = ClientApiInventory::scan(self::read($root.'/'.$file), $file);
        }

        return $inventory;
    }

    /** @param array<string, list<array{signature: string, line: int}>> $inventory @return list<string> */
    public function clientErrors(array $inventory): array
    {
        $manifest = $this->registry->manifest();
        $routes = [];
        foreach ($this->registry->all() as $operation) {
            foreach ($operation->routes as $route) {
                $routes[ClientApiInventory::shape($route)][$operation->id] = $operation;
            }
        }
        $gaps = [];
        foreach ($manifest['client_gaps'] as $gap) {
            $gaps[$gap['file']][$gap['signature']] = $gap;
        }
        $usedGaps = $usedMappings = $errors = [];
        foreach ($inventory as $file => $calls) {
            foreach ($calls as $call) {
                $signature = $call['signature'];
                $targets = $manifest['client_dynamic_paths'][$file][$signature] ?? [$signature];
                if (isset($manifest['client_dynamic_paths'][$file][$signature])) {
                    $usedMappings[$file][$signature] = true;
                }
                foreach ($targets as $target) {
                    if (isset($routes[$target])) {
                        if (isset($gaps[$file][$target])) {
                            $errors[] = "{$file}: stale gap [{$target}] now has a classified route; deliberately reconcile its operation.";
                        }
                        $referenced = array_filter($routes[$target], fn (OperationContract $operation) => in_array($file, $operation->sources, true));
                        if ($referenced === []) {
                            $errors[] = "{$file}:{$call['line']}: [{$target}] needs an operation source reference to this client module.";
                        }
                    } elseif (isset($gaps[$file][$target])) {
                        $usedGaps[$file][$target] = true;
                    } else {
                        $errors[] = "{$file}:{$call['line']}: unclassified API call [{$target}]. Add its real route operation, finite dynamic mapping or explicitly justified unwired gap.";
                    }
                }
            }
        }
        foreach ($gaps as $file => $entries) {
            foreach ($entries as $signature => $gap) {
                if (! isset($usedGaps[$file][$signature])) {
                    $errors[] = "Stale client gap [{$file} {$signature}]. The unmatched call no longer exists.";
                }
            }
        }
        foreach ($manifest['client_dynamic_paths'] as $file => $entries) {
            foreach ($entries as $signature => $targets) {
                if (! isset($usedMappings[$file][$signature])) {
                    $errors[] = "Stale dynamic mapping [{$file} {$signature}]. Review changed client syntax instead of retaining a blanket exception.";
                }
            }
        }

        return $errors;
    }

    /** @param array<string, list<string>> $catalogs @return list<string> */
    public function catalogErrors(array $catalogs): array
    {
        $errors = [];
        foreach ($catalogs as $name => $values) {
            $variants = [];
            foreach ($this->registry->all() as $operation) {
                if (in_array($name, $operation->catalogs, true)) {
                    $variants = [...$variants, ...$operation->variants];
                }
            }
            foreach (array_diff($values, $variants) as $value) {
                $errors[] = "Unclassified {$name} variant [{$value}]. Add its semantic operation/classification and reuse the canonical schema.";
            }
        }

        return $errors;
    }

    /** @return list<string> */
    private static function files(string $root, string $directory, array $extensions): array
    {
        $files = [];
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root.'/'.$directory, FilesystemIterator::SKIP_DOTS)) as $file) {
            if ($file->isFile() && in_array($file->getExtension(), $extensions, true)) {
                $files[] = substr($file->getPathname(), strlen($root) + 1);
            }
        }
        sort($files);

        return $files;
    }

    private static function read(string $path): string
    {
        if (! is_file($path) || ! is_readable($path)) {
            throw new RuntimeException("Missing or unreadable inventory source [{$path}].");
        }
        $content = file_get_contents($path);
        if ($content === false) {
            throw new RuntimeException("Cannot read inventory source [{$path}].");
        }

        return $content;
    }
}
