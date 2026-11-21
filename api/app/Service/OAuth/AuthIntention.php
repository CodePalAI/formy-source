<?php

namespace App\Service\OAuth;

use App\Service\Forms\TemplateSourceAttribution;

class AuthIntention
{
    public static function parse(mixed $value): ?array
    {
        if (!is_string($value) || strlen($value) > 2048) {
            return null;
        }
        [$path, $search] = array_pad(explode('?', $value, 2), 2, '');
        if (!in_array($path, ['/login', '/register', '/setup'], true)) {
            return null;
        }
        $values = [];
        foreach (explode('&', $search) as $part) {
            [$key, $raw] = array_pad(explode('=', $part, 2), 2, '');
            $values[urldecode($key)][] = urldecode($raw);
        }
        $single = static fn (string $key) => count($values[$key] ?? []) === 1 ? $values[$key][0] : null;
        $query = [];
        if (TemplateSourceAttribution::validSlug($single('template'))) {
            $query['template'] = $single('template');
        }
        if (TemplateSourceAttribution::validRef($single('ref'))) {
            $query['ref'] = $single('ref');
        }
        if (in_array($single('plan'), ['lite', 'basic', 'pro'], true)) {
            $query['plan'] = $single('plan');
            $query['yearly'] = $single('yearly') === 'true' ? 'true' : 'false';
        }

        return ['path' => $path, 'query' => $query];
    }

    public static function normalize(mixed $value): ?string
    {
        $parsed = self::parse($value);

        return $parsed === null ? null
            : $parsed['path'] . ($parsed['query'] === [] ? '' : '?' . http_build_query($parsed['query']));
    }
}
