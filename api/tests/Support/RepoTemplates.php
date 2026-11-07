<?php

namespace Tests\Support;

use App\Service\Templates\TemplateContentFiles;
use PHPUnit\Framework\Assert;

/**
 * A template this repository defines in client/data/templates/content/<slug>.json:
 * its owned definition, or the local record under "fallback", as the API serves it.
 *
 * A test that pins a template's legacy record (the migration that seeded or
 * fixed it, the copy it had) holds only while the template is not owned; the
 * template's revamp carries the test's intent into a test of its own. The
 * client's specs follow the same rule (client/test/support/template-ownership.js).
 */
final class RepoTemplates
{
    /**
     * @return array<string, mixed>
     */
    public static function record(string $slug): array
    {
        $files = app(TemplateContentFiles::class);
        $record = $files->ownedRecord($slug) ?? $files->localRecord($slug);
        Assert::assertIsArray($record, "client/data/templates/content/{$slug}.json defines no template");

        return $record;
    }

    public static function isOwned(string $slug): bool
    {
        return app(TemplateContentFiles::class)->isOwned($slug);
    }

    /**
     * The slugs whose legacy record a test may still pin: those not owned.
     *
     * @param  list<string>  $slugs
     * @return list<string>
     */
    public static function legacySlugs(array $slugs): array
    {
        return array_values(array_filter($slugs, fn (string $slug) => !self::isOwned($slug)));
    }

    /**
     * Skips the running test once a revamp has made one of the templates owned.
     */
    public static function skipOnceOwned(string ...$slugs): void
    {
        $owned = array_values(array_diff($slugs, self::legacySlugs($slugs)));
        if ($owned !== []) {
            Assert::markTestSkipped(implode(', ', $owned) . (count($owned) === 1 ? ' is' : ' are') . ' Formy-owned: this test pins the legacy record.');
        }
    }
}
