<?php

use Symfony\Component\Finder\Finder;

/**
 * A definition error whose key has no translation reaches the author as the
 * raw key, e.g. "validation.property.type_required". English lacked eleven of
 * the keys the definition validators use, and every locale without its own
 * entry falls back to English, so all of them showed the key.
 */
it('translates every definition validation key the validators use', function (string $locale) {
    $keys = [];
    foreach (Finder::create()->files()->name('*.php')->in(app_path()) as $file) {
        preg_match_all('/validation\.property\.[a-z_]+/', $file->getContents(), $matches);
        array_push($keys, ...$matches[0]);
    }
    $keys = array_values(array_unique($keys));

    expect($keys)->not->toBeEmpty();
    foreach ($keys as $key) {
        expect(trans()->hasForLocale($key, $locale))->toBeTrue("{$key} has no {$locale} translation.");
    }
})->with(['en', 'he']);
