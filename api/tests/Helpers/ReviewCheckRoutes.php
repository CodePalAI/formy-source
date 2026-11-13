<?php

namespace Tests\Helpers;

use Closure;
use Illuminate\Routing\Route as RoutingRoute;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use ReflectionException;
use ReflectionFunction;
use ReflectionFunctionAbstract;
use ReflectionIntersectionType;
use ReflectionMethod;
use ReflectionNamedType;
use ReflectionProperty;
use ReflectionType;
use ReflectionUnionType;

/**
 * The routes that can queue a proposal check (RunProposalReview), read from
 * the source rather than by calling each route, which would need its own
 * valid input. A class queues a check if it dispatches the job or names a
 * class that does. A route does if its method, a method of its class that it
 * calls, or a typed property it uses (a promoted constructor parameter too)
 * leads to such a class. Events, listeners and services bound to an
 * interface are not followed.
 */
final class ReviewCheckRoutes
{
    /** @var list<string> */
    public readonly array $queuers;

    /** @var array<string, array{class: ?string, namespace: string, imports: array<string, string>, source: string}> */
    private array $files;

    /** @param  list<string>  $paths  the directories to read, `app_path()` and any fixtures */
    public function __construct(array $paths)
    {
        $this->files = collect($paths)
            ->flatMap(fn (string $path) => File::allFiles($path))
            ->filter(fn ($file) => $file->getExtension() === 'php')
            ->mapWithKeys(fn ($file) => [realpath($file->getPathname()) => self::read($file->getContents())])
            ->all();

        $queuers = collect($this->files)->filter(fn ($file) => $file['class'] && self::dispatches($file['source']))->pluck('class')->all();
        do {
            $more = collect($this->files)->filter(fn ($file) => $file['class'] && ! in_array($file['class'], $queuers, true)
                && collect($queuers)->contains(fn ($class) => self::mentions($file['source'], $file, $class)))->pluck('class')->all();
            $queuers = [...$queuers, ...$more];
        } while ($more !== []);
        $this->queuers = $queuers;
    }

    /** @return Collection<int, RoutingRoute> */
    public function routes(): Collection
    {
        return collect(Route::getRoutes()->getRoutes())->filter(fn (RoutingRoute $route) => $this->routeQueues($route))->values();
    }

    private function routeQueues(RoutingRoute $route): bool
    {
        $uses = $route->getAction('uses');
        if ($uses instanceof Closure) {
            $body = self::code(new ReflectionFunction($uses));

            return self::dispatches($body) || collect($this->queuers)->contains(fn ($queuer) => preg_match('/\b'.preg_quote(class_basename($queuer), '/').'\b/', $body) === 1);
        }
        if (! is_string($uses) || ! str_contains($uses, '@')) {
            return false;
        }
        [$class, $method] = explode('@', $uses, 2);

        return class_exists($class) && method_exists($class, $method) && $this->methodQueues($class, $method);
    }

    /** @param  list<string>  $seen */
    private function methodQueues(string $class, string $method, array $seen = []): bool
    {
        $function = new ReflectionMethod($class, $method);
        $file = $this->files[realpath($function->getFileName())] ?? null;
        if ($file === null) {
            return false;
        }
        $others = array_values(array_diff($this->queuers, [$file['class']]));
        $body = self::code($function);
        if (self::dispatches($body) || collect($others)->contains(fn ($queuer) => self::mentions($body, $file, $queuer))) {
            return true;
        }
        // A dependency the class holds: only the property's declared type names it.
        preg_match_all('/\$this->(\w+)(?!\w)(?!\s*\()/', $body, $properties);
        foreach (array_unique($properties[1]) as $property) {
            if (array_intersect(self::propertyTypes($class, $property), $others) !== []) {
                return true;
            }
        }
        preg_match_all('/(?:\$this->|self::|static::)(\w+)\s*\(/', $body, $calls);

        return collect($calls[1])->unique()->contains(fn ($callee) => ! in_array($callee, [$method, ...$seen], true)
            && method_exists($class, $callee) && $this->methodQueues($class, $callee, [...$seen, $method]));
    }

    /** @return array{class: ?string, namespace: string, imports: array<string, string>, source: string} */
    private static function read(string $source): array
    {
        preg_match('/^namespace\s+([^;\s]+)\s*;/m', $source, $namespace);
        preg_match('/^(?:(?:final|abstract|readonly)\s+)*(?:class|trait|enum|interface)\s+(\w+)/m', $source, $class);
        preg_match_all('/^use\s+\\\\?([\w\\\\]+)(?:\s+as\s+(\w+))?\s*;/m', $source, $uses, PREG_SET_ORDER);
        $imports = [];
        foreach ($uses as $use) {
            $imports[($use[2] ?? '') ?: class_basename($use[1])] = $use[1];
        }

        return [
            'class' => isset($class[1]) ? ltrim(($namespace[1] ?? '').'\\'.$class[1], '\\') : null,
            'namespace' => $namespace[1] ?? '',
            'imports' => $imports,
            'source' => $source,
        ];
    }

    private static function dispatches(string $code): bool
    {
        return preg_match('/RunProposalReview::dispatch\w*\s*\(|new\s+[\w\\\\]*RunProposalReview\b/', $code) === 1;
    }

    /** @param  array{namespace: string, imports: array<string, string>}  $file */
    private static function mentions(string $code, array $file, string $class): bool
    {
        $names = array_keys($file['imports'], $class, true);
        if (Str::beforeLast($class, '\\') === $file['namespace']) {
            $names[] = class_basename($class);
        }

        return (str_contains($code, $class) && preg_match('/'.preg_quote($class, '/').'\b/', $code) === 1)
            || collect($names)->contains(fn ($name) => str_contains($code, $name) && preg_match('/\b'.preg_quote($name, '/').'\b/', $code) === 1);
    }

    /** @return list<string> */
    private static function propertyTypes(string $class, string $property): array
    {
        try {
            return self::typeNames((new ReflectionProperty($class, $property))->getType());
        } catch (ReflectionException) {
            return [];
        }
    }

    /** @return list<string> */
    private static function typeNames(?ReflectionType $type): array
    {
        return match (true) {
            $type instanceof ReflectionNamedType => $type->isBuiltin() ? [] : [ltrim($type->getName(), '\\')],
            $type instanceof ReflectionUnionType, $type instanceof ReflectionIntersectionType => collect($type->getTypes())->flatMap(fn ($inner) => self::typeNames($inner))->values()->all(),
            default => [],
        };
    }

    private static function code(ReflectionFunctionAbstract $function): string
    {
        return implode('', array_slice(
            file($function->getFileName()),
            $function->getStartLine() - 1,
            $function->getEndLine() - $function->getStartLine() + 1,
        ));
    }
}
