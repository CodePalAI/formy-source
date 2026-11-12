<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class JsonObject
{
    /** @var array<string, mixed> */
    private array $members;

    /** @var list<array{0: string, 1: mixed}> */
    private array $entries;

    /**
     * @param list<array{0: string, 1: mixed}> $entries
     */
    private function __construct(array $entries)
    {
        $this->entries = $entries;
        $members = [];
        foreach ($entries as [$key, $value]) {
            $members[$key] = $value;
        }
        $this->members = $members;
    }

    /**
     * @param array<string, mixed> $members
     */
    public static function fromArray(array $members): self
    {
        if (array_is_list($members) && $members !== []) {
            throw new EvidenceCoreException('schema', 'JsonObject requires an associative array');
        }

        $entries = [];
        foreach ($members as $key => $value) {
            $entries[] = [(string) $key, $value];
        }

        return new self($entries);
    }

    /**
     * @param list<array{0: string, 1: mixed}> $entries
     */
    public static function fromEntries(array $entries): self
    {
        return new self($entries);
    }

    public static function empty(): self
    {
        return new self([]);
    }

    public function has(string $key): bool
    {
        return array_key_exists($key, $this->members);
    }

    public function get(string $key): mixed
    {
        if (! $this->has($key)) {
            throw new EvidenceCoreException('schema', "Missing JSON member {$key}");
        }

        return $this->members[$key];
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return $this->members;
    }

    /**
     * @return list<array{0: string, 1: mixed}>
     */
    public function entries(): array
    {
        return $this->entries;
    }
}
