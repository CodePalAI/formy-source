<?php

namespace App\Service\Templates;

use Illuminate\Support\Facades\Log;
use JsonException;

/**
 * The template files the site renders from, read for the API. The contract is
 * client/data/templates/README.md: one content file per template
 * (content/<slug>.json) and at most one cover (covers/<slug>.json). The API
 * image carries a copy under resources/data/templates; a checkout reads the
 * client's directory beside the API.
 *
 * A content file is one of three kinds:
 * - owned ("origin": "formy"): the template's whole Hebrew definition, under
 *   "template". It is the template, whatever else has the slug, and the API
 *   serves the record client/lib/templates/formy-owned.js builds from it;
 * - local: a template authored here, its whole record under "fallback";
 * - Hebrew overlay: only "he", over a template the API proxies from upstream.
 *
 * A cover applies to any template; without one an owned template shows the
 * neutral site image (client/lib/templates/template-cover.js).
 */
final class TemplateContentFiles
{
    public const FORMY_ORIGIN = 'formy';

    /** What an owned file replaced: client/lib/templates/formy-owned.js. */
    public const REPLACED_KINDS = ['upstream_proxy', 'formy_db', 'local_only'];

    /** DEFAULT_TEMPLATE_MEDIA_BASE_URL in client/lib/templates/template-media.js. */
    public const MEDIA_BASE_URL = 'https://assets.formy.co.il/media/templates/';

    /** TEMPLATE_COVER_FALLBACK_IMAGE_URL in client/lib/templates/template-cover.js. */
    public const COVER_FALLBACK_PATH = '/img/social-preview.jpg';

    /**
     * The columns a local template's record seeds into `templates`
     * (Template::$fillable without creator_id and publicly_listed).
     */
    public const LOCAL_RECORD_COLUMNS = [
        'name', 'slug', 'description', 'short_description', 'image_url',
        'structure', 'questions', 'industries', 'types', 'related_templates',
    ];

    /**
     * Where the API image bundles client/data/templates, under resource_path()
     * (docker/Dockerfile.api; TemplateContentBundleTest holds the two together).
     */
    public const BUNDLED_PATH = 'data/templates';

    /** The client's directory beside the API in a checkout, under base_path(). */
    public const CHECKOUT_PATH = '../client/data/templates';

    /** TEMPLATE_CONTENT_SLUG in client/lib/templates/template-content-files.mjs. */
    private const SLUG = '/^[a-z0-9][a-z0-9-]*$/D';

    private const SCHEMA = 1;

    /** Production reading anything but the bundle is reported once per process. */
    private static bool $fallbackReported = false;

    /** @var array<string, array<string, mixed>|null> slug => parsed content file, null when unusable */
    private array $contents = [];

    /** @var array<string, string|null> slug => cover image URL, null when none */
    private array $covers = [];

    public function __construct(private readonly ?string $root = null)
    {
    }

    public function root(): string
    {
        if ($this->root !== null) {
            return rtrim($this->root, '/');
        }
        [$root, $source] = self::locate(resource_path(self::BUNDLED_PATH), base_path(self::CHECKOUT_PATH));
        if ($source !== 'bundled' && !self::$fallbackReported && app()->isProduction()) {
            self::$fallbackReported = true;
            // Without the bundle every owned slug reads as unowned, so the API
            // would serve the stale `templates` rows in their place.
            Log::error('Template content files are not bundled in the API image.', ['source' => $source]);
        }

        return $root;
    }

    /**
     * Where root() reads from: "explicit" (a root given to the constructor),
     * "bundled" (the API image's copy), "checkout" (the client's directory
     * beside the API) or "missing" (neither has content/). Reported by
     * /api/healthcheck, so a deploy shows which one production reads.
     */
    public function source(): string
    {
        if ($this->root !== null) {
            return 'explicit';
        }

        return self::locate(resource_path(self::BUNDLED_PATH), base_path(self::CHECKOUT_PATH))[1];
    }

    /**
     * The bundled directory when it has content/, else the checkout's.
     *
     * @return array{0: string, 1: 'bundled'|'checkout'|'missing'}
     */
    public static function locate(string $bundled, string $checkout): array
    {
        if (is_dir($bundled . '/content')) {
            return [$bundled, 'bundled'];
        }

        return [$checkout, is_dir($checkout . '/content') ? 'checkout' : 'missing'];
    }

    public static function isSlug(mixed $slug): bool
    {
        return is_string($slug) && strlen($slug) <= 160 && preg_match(self::SLUG, $slug) === 1;
    }

    /**
     * Every slug with a content file, in byte order.
     *
     * @return list<string>
     */
    public function slugs(): array
    {
        $names = @scandir($this->root() . '/content');
        if ($names === false) {
            Log::warning('Template content directory is unreadable.', ['path' => $this->root() . '/content']);

            return [];
        }
        $slugs = [];
        foreach ($names as $name) {
            if (str_ends_with($name, '.json') && self::isSlug($slug = substr($name, 0, -5))) {
                $slugs[] = $slug;
            }
        }
        sort($slugs, SORT_STRING);

        return $slugs;
    }

    /**
     * The parsed content file, or null when the slug has none or it is unusable.
     *
     * @return array<string, mixed>|null
     */
    public function content(string $slug): ?array
    {
        if (array_key_exists($slug, $this->contents)) {
            return $this->contents[$slug];
        }
        if (!self::isSlug($slug)) {
            return null;
        }
        $path = $this->root() . "/content/{$slug}.json";

        return $this->contents[$slug] = is_file($path) ? $this->parseContent($slug, (string) file_get_contents($path)) : null;
    }

    public function isOwned(string $slug): bool
    {
        return ($this->content($slug)['origin'] ?? null) === self::FORMY_ORIGIN;
    }

    /**
     * Whether the API may proxy the slug from upstream: its file is only a
     * Hebrew overlay. A template without one is not on the site, and a local
     * or owned template is served from its file.
     */
    public function allowsUpstream(string $slug): bool
    {
        $content = $this->content($slug);

        return $content !== null && !isset($content['origin']) && !isset($content['fallback']) && isset($content['he']);
    }

    /**
     * The local template's record (its "fallback"), or null.
     *
     * @return array<string, mixed>|null
     */
    public function localRecord(string $slug): ?array
    {
        $fallback = $this->content($slug)['fallback'] ?? null;

        return is_array($fallback) ? $fallback : null;
    }

    /**
     * Every local template's record as it seeds a `templates` row: the
     * seeded columns only, a missing one as null, in slug order.
     *
     * @return list<array<string, mixed>>
     */
    public function localCatalog(): array
    {
        $catalog = [];
        foreach ($this->slugs() as $slug) {
            if (($record = $this->localRecord($slug)) !== null) {
                $catalog[] = array_combine(
                    self::LOCAL_RECORD_COLUMNS,
                    array_map(fn (string $column) => $record[$column] ?? null, self::LOCAL_RECORD_COLUMNS),
                );
            }
        }

        return $catalog;
    }

    /**
     * Every owned slug, in gallery order: by "local_order", one without it
     * after every numbered one, then by slug (localTemplateRecords() in
     * template-content-files.mjs).
     *
     * @return list<string>
     */
    public function ownedSlugs(): array
    {
        $owned = [];
        foreach ($this->slugs() as $slug) {
            if (!array_key_exists($slug, $this->contents)) {
                $raw = (string) @file_get_contents($this->root() . "/content/{$slug}.json");
                // Most files are overlays; only a file naming an origin can be owned.
                if (!str_contains($raw, '"origin"')) {
                    continue;
                }
                $this->contents[$slug] = $this->parseContent($slug, $raw);
            }
            if ($this->isOwned($slug)) {
                $order = $this->contents[$slug]['local_order'] ?? null;
                $owned[$slug] = is_int($order) ? $order : PHP_INT_MAX;
            }
        }
        uksort($owned, fn (string $a, string $b) => ($owned[$a] <=> $owned[$b]) ?: strcmp($a, $b));

        return array_keys($owned);
    }

    /**
     * The owned template's record, as formyOwnedRecord() builds it on the
     * client, or null when the slug is not owned. Its id is the caller's: an
     * owned template has none of its own.
     *
     * @return array<string, mixed>|null
     */
    public function ownedRecord(string $slug): ?array
    {
        if (!$this->isOwned($slug)) {
            return null;
        }
        $content = $this->content($slug);
        $template = $content['template'];
        // The API gives it the system row's id, or none; from_prod marks a proxied record.
        unset($template['id'], $template['from_prod']);

        return [
            ...$template,
            'creator_id' => null,
            'publicly_listed' => $template['publicly_listed'] ?? true,
            'image_url' => $this->imageUrl($slug, null, true),
            'provenance' => [
                'origin' => self::FORMY_ORIGIN,
                'replaced' => $content['replaced'],
                'revamped_at' => $content['revamped_at'],
            ],
        ];
    }

    /**
     * The image a template shows: its cover when it has a valid one, else
     * the neutral site image for an owned template, else the image it has.
     */
    public function imageUrl(string $slug, mixed $current, bool $owned = false): mixed
    {
        return $this->coverImageUrl($slug) ?? ($owned ? front_url(self::COVER_FALLBACK_PATH) : $current);
    }

    /**
     * The 1280px JPG of the template's cover, or null when it has no valid
     * cover (isTemplateCover() and coverImageUrl() in template-cover.js).
     */
    public function coverImageUrl(string $slug): ?string
    {
        if (array_key_exists($slug, $this->covers)) {
            return $this->covers[$slug];
        }
        if (!self::isSlug($slug)) {
            return null;
        }
        $path = $this->root() . "/covers/{$slug}.json";
        $cover = is_file($path) ? $this->decode("covers/{$slug}.json", (string) file_get_contents($path)) : null;
        $valid = is_array($cover) && ($cover['schema'] ?? null) === self::SCHEMA && ($cover['slug'] ?? null) === $slug
            && is_string($cover['version'] ?? null) && preg_match('/^[0-9a-f]{8}$/D', $cover['version']) === 1;

        return $this->covers[$slug] = $valid ? self::MEDIA_BASE_URL . "{$slug}-cover.{$cover['version']}.jpg" : null;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function parseContent(string $slug, string $raw): ?array
    {
        $content = $this->decode("content/{$slug}.json", $raw);
        if (!is_array($content) || ($content['schema'] ?? null) !== self::SCHEMA) {
            return null;
        }
        if (!array_key_exists('origin', $content)) {
            return $content;
        }
        $template = $content['template'] ?? null;
        $owned = $content['origin'] === self::FORMY_ORIGIN
            && !isset($content['he']) && !isset($content['fallback'])
            && in_array($content['replaced'] ?? null, self::REPLACED_KINDS, true)
            && is_string($content['revamped_at'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $content['revamped_at']) === 1
            && is_array($template) && !array_is_list($template) && ($template['slug'] ?? null) === $slug;
        if (!$owned) {
            // The client's validator fails CI on such a file; production never guesses at one.
            Log::warning('Template content file names an origin but is not a valid owned template.', ['slug' => $slug]);

            return null;
        }

        return $content;
    }

    private function decode(string $name, string $raw): mixed
    {
        try {
            return json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            Log::warning('Template data file is not valid JSON.', ['file' => $name]);

            return null;
        }
    }
}
