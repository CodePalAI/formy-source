<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

final class Merkle
{
    public static function leafHash(string $leafBytes): string
    {
        return hash('sha256', "\x00" . $leafBytes, true);
    }

    public static function nodeHash(string $left, string $right): string
    {
        if (strlen($left) !== 32 || strlen($right) !== 32) {
            throw new EvidenceCoreException('invalid_merkle');
        }

        return hash('sha256', "\x01" . $left . $right, true);
    }

    /** @param list<string> $leafBytes */
    public static function root(array $leafBytes): string
    {
        return self::mth($leafBytes);
    }

    /** @param list<string> $leaves @return list<string> */
    public static function inclusionProof(array $leaves, int $index): array
    {
        if ($index < 0 || $index >= count($leaves)) {
            throw new EvidenceCoreException('invalid_merkle');
        }

        return self::path($leaves, $index);
    }

    /** @param list<string> $path */
    public static function verifyInclusion(string $leafBytes, int $index, int $treeSize, array $path, string $root): bool
    {
        if ($treeSize <= 0 || $index < 0 || $index >= $treeSize || strlen($root) !== 32) {
            return false;
        }
        foreach ($path as $node) {
            if (! is_string($node) || strlen($node) !== 32) {
                return false;
            }
        }

        $fn = $index;
        $sn = $treeSize - 1;
        $computed = self::leafHash($leafBytes);
        foreach ($path as $node) {
            if (($fn % 2) === 1 || $fn === $sn) {
                $computed = self::nodeHash($node, $computed);
                while (($fn % 2) === 0 && $fn !== 0) {
                    $fn = intdiv($fn, 2);
                    $sn = intdiv($sn, 2);
                }
            } else {
                $computed = self::nodeHash($computed, $node);
            }
            $fn = intdiv($fn, 2);
            $sn = intdiv($sn, 2);
        }

        return hash_equals($root, $computed);
    }

    /** @param list<string> $leaves */
    private static function mth(array $leaves): string
    {
        $n = count($leaves);
        if ($n === 0) {
            return hash('sha256', '', true);
        }
        if ($n === 1) {
            return self::leafHash($leaves[0]);
        }
        $k = self::largestPowerOfTwoBelow($n);

        return self::nodeHash(self::mth(array_slice($leaves, 0, $k)), self::mth(array_slice($leaves, $k)));
    }

    /** @param list<string> $leaves @return list<string> */
    private static function path(array $leaves, int $m): array
    {
        $n = count($leaves);
        if ($n === 1) {
            return [];
        }
        $k = self::largestPowerOfTwoBelow($n);
        if ($m < $k) {
            return [...self::path(array_slice($leaves, 0, $k), $m), self::mth(array_slice($leaves, $k))];
        }

        return [...self::path(array_slice($leaves, $k), $m - $k), self::mth(array_slice($leaves, 0, $k))];
    }

    private static function largestPowerOfTwoBelow(int $n): int
    {
        $k = 1;
        while (($k << 1) < $n) {
            $k <<= 1;
        }

        return $k;
    }
}
