<?php

namespace App\Http\Controllers\Forms;

use App\Http\Requests\Templates\FormTemplateRequest;
use App\Http\Resources\FormTemplateResource;
use App\Models\Template;
use App\Service\Templates\TemplateContentFiles;
use App\Service\Templates\UpstreamClaimEdits;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use App\Http\Controllers\Controller;
use Throwable;
use UnexpectedValueException;

class TemplateController extends Controller
{
    /** Any URL on opnform.com or one of its subdomains. */
    private const OPNFORM_URL = '~^https?://(?:[a-z0-9-]+\\.)*opnform\\.com(?:[/:?#]|$)~i';

    /** Seconds a request may wait for the upstream catalog when nothing is cached. */
    private const UPSTREAM_INLINE_TIMEOUT = 3;

    /** Seconds the refresh that runs after a response may wait for it. */
    private const UPSTREAM_REFRESH_TIMEOUT = 10;

    /**
     * The longest a refresh holds the catalog's lock. With no limit, a worker
     * killed mid-refresh would leave the lock behind, and every later refresh
     * would skip it until the cache store is next emptied.
     */
    private const REFRESH_LOCK_SECONDS = 30;

    /** Seconds the cached catalog stays fresh, and seconds it is kept at all. */
    private const CATALOG_TTL = [3600, 86400];

    /**
     * Taken by the first refresh after a cold start, so the other requests that
     * found nothing cached at the same moment do not fetch upstream again.
     */
    private const COLD_START_REFRESH_KEY = 'prod_templates:cold_start_refresh';

    private const COLD_START_REFRESH_SECONDS = 60;

    /** Set when an inline fetch fails, so the requests behind it do not wait again. */
    private const UPSTREAM_DOWN_KEY = 'prod_templates:upstream_down';

    private const UPSTREAM_DOWN_SECONDS = 60;

    /**
     * The last catalog upstream served, in the database cache store: every API
     * boot's optimize:clear empties the default store (Redis), not this one.
     */
    private const LAST_GOOD_STORE = 'database';

    private const LAST_GOOD_KEY = 'prod_templates:last_good';

    /** An upstream catalog with fewer templates than this share of the last good one is refused. */
    private const UPSTREAM_MIN_SHARE_PERCENT = 80;

    public function __construct(
        private readonly TemplateContentFiles $contentFiles,
        private readonly UpstreamClaimEdits $claimEdits,
    ) {
    }

    private function summarizeTemplateArray(array $template): array
    {
        return [
            'id' => $template['id'] ?? null,
            'name' => $template['name'] ?? null,
            'slug' => $template['slug'] ?? null,
            'short_description' => $template['short_description'] ?? null,
            'image_url' => $template['image_url'] ?? null,
            'cover_image_url' => $template['cover_image_url'] ?? null,
            'publicly_listed' => $template['publicly_listed'] ?? true,
            'industries' => $template['industries'] ?? [],
            'types' => $template['types'] ?? [],
            'related_templates' => $template['related_templates'] ?? [],
            'created_at' => $template['created_at'] ?? null,
            'updated_at' => $template['updated_at'] ?? null,
            'is_new' => $template['is_new'] ?? false,
            ...(isset($template['provenance']) ? ['provenance' => $template['provenance']] : []),
        ];
    }

    /**
     * Formy: a template the repo owns (client/data/templates/content/<slug>.json
     * with "origin": "formy") as the API serves it: the record the site renders,
     * whatever a `templates` row or the upstream catalog says for the slug. Its
     * id is the system row's, when one exists, so nothing that stored that id
     * loses it; it has no upstream id. Null when the slug is not owned.
     *
     * @param  array<string, Template>|null  $rows  system rows by slug, when the caller already has them
     */
    private function servedOwnedTemplate(string $slug, bool $summary, ?array $rows = null): ?array
    {
        $record = $this->contentFiles->ownedRecord($slug);
        if ($record === null) {
            return null;
        }
        $row = $rows === null
            ? Template::query()->whereNull('creator_id')->where('slug', $slug)->first(['id', 'created_at'])
            : ($rows[$slug] ?? null);
        $revampedAt = CarbonImmutable::parse($record['provenance']['revamped_at'], 'Asia/Jerusalem')->startOfDay()->utc();
        $record = [
            'id' => $row?->id,
            ...$record,
            'share_url' => front_url('/templates/' . $slug),
            'created_at' => $row?->created_at,
            'updated_at' => $revampedAt,
            'is_new' => false,
        ];

        return $summary ? $this->summarizeTemplateArray($record) : $record;
    }

    /**
     * Formy: the public list with every owned template served from its file.
     * A listed entry for an owned slug is replaced where it stands, so the
     * gallery keeps its order; one the file unlists is dropped. An owned
     * template that nothing listed joins the end, in gallery order.
     */
    private function withOwnedTemplates(array $payload, bool $summary): array
    {
        $owned = $this->contentFiles->ownedSlugs();
        if ($owned === []) {
            return $payload;
        }
        $rows = Template::query()->whereNull('creator_id')->whereIn('slug', $owned)
            ->get(['id', 'slug', 'created_at'])->keyBy('slug')->all();
        $records = [];
        foreach ($owned as $slug) {
            $record = $this->servedOwnedTemplate($slug, $summary, $rows);
            $records[$slug] = $record !== null && $record['publicly_listed'] === true ? $record : null;
        }
        $served = [];
        $listed = [];
        foreach ($payload as $template) {
            $slug = $template['slug'] ?? null;
            if (!is_string($slug) || !array_key_exists($slug, $records)) {
                $served[] = $template;
            } elseif ($records[$slug] !== null && !isset($listed[$slug])) {
                $served[] = $records[$slug];
                $listed[$slug] = true;
            }
        }
        foreach ($records as $slug => $record) {
            if ($record !== null && !isset($listed[$slug])) {
                $served[] = $record;
            }
        }

        return $served;
    }

    /**
     * Formy: an upstream record as the API may serve it. Its English loses what
     * Formy doesn't serve (UpstreamClaimEdits).
     * Transitional, for as long as templates are proxied from upstream.
     */
    private function servedUpstreamTemplate(array $template): array
    {
        return $this->withCover($this->claimEdits->apply($this->withoutUpstreamLinks($template)));
    }

    /**
     * Formy: OpnForm's share link, its from_prod marker and every opnform.com
     * URL go: Formy serves the page. The audit reads a record the same way.
     */
    private function withoutUpstreamLinks(array $template): array
    {
        unset($template['share_url'], $template['from_prod']);
        array_walk_recursive($template, function (&$value) {
            if (is_string($value) && preg_match(self::OPNFORM_URL, $value) === 1) {
                $value = null;
            }
        });

        return $template;
    }

    /** Formy: the image a Formy cover gives the template, when it has one. */
    private function withCover(array $template): array
    {
        if (is_string($template['slug'] ?? null) && ($cover = $this->contentFiles->coverImageUrl($template['slug'])) !== null) {
            $template['image_url'] = $cover;
        }

        return $template;
    }

    /**
     * Formy: the upstream catalog, for Cache::flexible(). An inline fetch holds
     * up a request, so it gets 3 seconds rather than 10, and a failed one is
     * remembered for a minute: through an outage, one request a minute waits
     * and the others are answered at once. A failure falls back to the stale
     * catalog, then to the last good one, which outlives a deploy; it is never
     * cached as an empty catalog. An empty or shrunken catalog is a failure.
     */
    private function fetchUpstreamCatalog(bool $inline): array
    {
        if ($inline && Cache::has(self::UPSTREAM_DOWN_KEY)) {
            throw new ConnectionException('The upstream template catalog failed less than a minute ago.');
        }

        try {
            $response = Http::timeout($inline ? self::UPSTREAM_INLINE_TIMEOUT : self::UPSTREAM_REFRESH_TIMEOUT)
                ->get('https://api.opnform.com/templates')->throw();
            $catalog = $response->json();

            if (! $response->successful() || ! is_array($catalog) || ! array_is_list($catalog)
                || collect($catalog)->contains(fn ($item) => ! is_array($item) || ! is_string($item['slug'] ?? null) || $item['slug'] === '')) {
                throw new UnexpectedValueException('Invalid upstream template catalog.');
            }

            $this->refuseShrunkenCatalog($catalog);
            $this->rememberLastGoodCatalog($catalog);
            $this->auditClaimEdits($catalog);

            return $catalog;
        } catch (ConnectionException | RequestException | UnexpectedValueException $error) {
            Log::warning('Upstream template catalog fetch failed', ['exception' => $error::class, 'inline' => $inline]);

            $stale = Cache::get('prod_templates');
            if (is_array($stale)) {
                return $stale;
            }

            $lastGood = $this->lastGoodCatalog();
            if ($lastGood !== null) {
                return $lastGood;
            }

            if ($inline) {
                Cache::put(self::UPSTREAM_DOWN_KEY, true, self::UPSTREAM_DOWN_SECONDS);
            }

            // Do not cache a failed request as a successfully empty catalog.
            throw $error;
        }
    }

    /**
     * An empty catalog, or one with under 80% of the last good one's templates,
     * is upstream failing (a bad deploy on their side, or blocking us), not
     * retiring templates: taken as the catalog, it would 404 and noindex every
     * page it dropped. It is refused like any failure, so the last good
     * catalog stays until upstream recovers. To accept a deliberate cut that
     * large: php artisan cache:forget prod_templates:last_good database, then
     * php artisan cache:forget prod_templates.
     */
    private function refuseShrunkenCatalog(array $catalog): void
    {
        $slugs = array_unique(array_column($catalog, 'slug'));
        $lastGood = $this->lastGoodCatalog() ?? Cache::get('prod_templates');
        $lastGoodSlugs = is_array($lastGood) ? array_unique(array_column($lastGood, 'slug')) : [];

        if ($slugs !== [] && count($slugs) * 100 >= count($lastGoodSlugs) * self::UPSTREAM_MIN_SHARE_PERCENT) {
            return;
        }

        $dropped = array_values(array_diff($lastGoodSlugs, $slugs));
        Log::warning('Refused an empty or shrunken upstream template catalog', [
            'templates' => count($slugs),
            'last_good_templates' => count($lastGoodSlugs),
            'dropped' => count($dropped),
            'dropped_slugs' => array_slice($dropped, 0, 20),
        ]);

        throw new UnexpectedValueException(sprintf(
            'The upstream template catalog has %d templates; the last good one had %d.',
            count($slugs),
            count($lastGoodSlugs),
        ));
    }

    /** A copy that cannot be kept costs only the fallback, never the catalog just fetched. */
    private function rememberLastGoodCatalog(array $catalog): void
    {
        try {
            Cache::store(self::LAST_GOOD_STORE)->forever(self::LAST_GOOD_KEY, $catalog);
        } catch (Throwable $error) {
            Log::warning('Could not keep the last good upstream template catalog', ['exception' => $error::class]);
        }
    }

    /**
     * Formy: once per refresh, the records this catalog will serve are read
     * against the claim edits, since upstream can reword a record at any time.
     * What differs goes to Sentry; the catalog is served either way.
     */
    private function auditClaimEdits(array $catalog): void
    {
        try {
            $this->claimEdits->report($this->claimEdits->audit(array_map(
                fn (array $item) => $this->withoutUpstreamLinks($item),
                array_filter(
                    $catalog,
                    fn ($item) => is_array($item) && is_string($item['slug'] ?? null)
                        && ($item['publicly_listed'] ?? true) === true
                        && $this->contentFiles->allowsUpstream($item['slug']),
                ),
            )));
        } catch (Throwable $error) {
            report($error);
        }
    }

    private function lastGoodCatalog(): ?array
    {
        try {
            $catalog = Cache::store(self::LAST_GOOD_STORE)->get(self::LAST_GOOD_KEY);
        } catch (Throwable $error) {
            Log::warning('Could not read the last good upstream template catalog', ['exception' => $error::class]);

            return null;
        }

        return is_array($catalog) && array_is_list($catalog) ? $catalog : null;
    }

    /**
     * After a cold start answered from the last good catalog: every request that
     * found nothing cached defers this, and only the first to run it fetches.
     * A failed fetch keeps the last good catalog until the hourly refresh.
     */
    private function refreshAfterColdStart(): void
    {
        if (! Cache::add(self::COLD_START_REFRESH_KEY, true, self::COLD_START_REFRESH_SECONDS)) {
            return;
        }

        Cache::put('prod_templates', $this->fetchUpstreamCatalog(false), self::CATALOG_TTL[1]);
    }

    private function getProdTemplates($slug = false, bool $summary = false, bool $required = false)
    {
        if (!config('app.self_hosted') || !config('opnform.show_official_templates')) {
            return [];
        }

        // flexible() runs the closure inline only when nothing is cached, as on
        // the first requests after a boot's optimize:clear empties Redis. They
        // are answered from the last good catalog at once and refreshed once
        // after the response; only with no last good catalog does a request
        // wait for upstream. A stale catalog is served at once and refreshed
        // after the response; the closure reads $inline by reference, so a
        // refresh sees false.
        $inline = true;
        $coldStart = false;
        try {
            $prodTemplates = Cache::flexible('prod_templates', self::CATALOG_TTL, function () use (&$inline, &$coldStart) {
                if ($inline && ($lastGood = $this->lastGoodCatalog()) !== null) {
                    $coldStart = true;

                    return $lastGood;
                }

                return $this->fetchUpstreamCatalog($inline);
            }, ['seconds' => self::REFRESH_LOCK_SECONDS]) ?? [];
        } catch (ConnectionException | RequestException | UnexpectedValueException $error) {
            if ($slug || $required) {
                abort(503, 'Template catalog temporarily unavailable.', [
                    'Retry-After' => '30',
                    'Cache-Control' => 'no-store',
                ]);
            }

            return [];
        } finally {
            $inline = false;
        }

        if ($coldStart) {
            // Even after a 404 for a template the last good catalog lacks.
            defer(fn () => $this->refreshAfterColdStart(), self::COLD_START_REFRESH_KEY, always: true);
        }

        // Formy: only a template the site has a page for, by its content file:
        // a Hebrew overlay over the upstream record, or an owned template that
        // replaces it (in place, in index()). Anything else is not Formy's to serve.
        $prodTemplates = array_values(array_map(
            fn ($item) => $this->servedUpstreamTemplate($item),
            array_filter(
                $prodTemplates,
                fn ($item) => ($item['publicly_listed'] ?? true) === true
                    && ($this->contentFiles->allowsUpstream($item['slug']) || $this->contentFiles->isOwned($item['slug'])),
            ),
        ));
        if ($slug) {
            $prodTemplates = collect($prodTemplates)->filter(function ($item) use ($slug) {
                return $item['slug'] === $slug;
            })->toArray();
        }

        if ($summary) {
            return collect($prodTemplates)
                ->map(fn ($item) => $this->summarizeTemplateArray($item))
                ->toArray();
        }

        return $prodTemplates;
    }

    public function index(Request $request)
    {
        $limit = (int) $request->get('limit', 0);
        $onlyMy = $request->boolean('onlymy');
        $summary = $request->boolean('summary');

        // "My templates" is a personal shelf. A guest owns nothing, so the only
        // honest answer is an empty list -- this route is public, and without
        // the guard `onlymy` silently degraded into "every listed template",
        // which is what the dashboard would then present as *yours*.
        if ($onlyMy && ! Auth::check()) {
            return response()->json([]);
        }

        $query = Template::query();

        if ($onlyMy) {
            $query->where('creator_id', Auth::id());
        } elseif (Auth::check() && ! $request->boolean('public_only')) {
            $query->where(function ($q) {
                $q->where('publicly_listed', true)
                    ->orWhere('creator_id', Auth::id());
            });
        } else {
            $query->where('publicly_listed', true);
        }

        if ($limit > 0) {
            $query->limit($limit);
        }

        $templates = $query->orderByDesc('created_at')->get();

        // Formy: keep upstream parity and only suppress the upstream catalog once localized
        // template copies actually exist locally. Without that fallback, Hebrew mode returns an
        // empty catalog because the app locale is pinned to `he` by middleware.
        //
        // `onlymy` is excluded outright: the upstream catalog belongs to nobody on this
        // installation, so merging it into a personal shelf listed hundreds of official
        // templates as the user's own -- and offered "delete" on rows they never created.
        $shouldMergeProd = false;

        if (! $onlyMy) {
            $hasLocalizedCatalog = Template::query()
                ->whereNull('creator_id')
                ->where('publicly_listed', true)
                ->where('slug', 'like', '%-he')
                ->exists();
            $shouldMergeProd = app()->getLocale() === 'en' || ! $hasLocalizedCatalog;
        }

        $payload = array_map(
            fn ($template) => $this->withCover($template),
            FormTemplateResource::collection($templates)->toArray($request),
        );

        if ($shouldMergeProd) {
            $prodTemplates = $this->getProdTemplates(
                false,
                $summary,
                $templates->isEmpty() && $this->contentFiles->ownedSlugs() === [],
            );
            // A local record wins even when it is unlisted or outside this page.
            $localSlugs = Template::whereIn('slug', array_column($prodTemplates, 'slug'))
                ->pluck('slug')->all();
            $payload = array_merge($payload, array_values(array_filter(
                $prodTemplates,
                fn ($template) => ! in_array($template['slug'], $localSlugs, true),
            )));
        }

        if (! $onlyMy) {
            $payload = $this->withOwnedTemplates($payload, $summary);
        }

        return response()->json($limit > 0 ? array_slice($payload, 0, $limit) : $payload);
    }

    public function create(FormTemplateRequest $request)
    {
        $this->authorize('create', Template::class);

        // Create template
        $template = $request->getTemplate();
        $template->save();

        return $this->success([
            'message' => trans('messages.template.created'),
            'template_id' => $template->id,
            'data' => new FormTemplateResource($template),
        ]);
    }

    public function update(FormTemplateRequest $request, string $id)
    {
        $template = Template::findOrFail($id);
        $this->authorize('update', $template);
        $this->abortIfOwnedByRepo($template);

        $template->update($request->getUpdateAttributes());

        return $this->success([
            'message' => trans('messages.template.updated'),
            'template_id' => $template->id,
            'data' => new FormTemplateResource($template),
        ]);
    }

    public function destroy($id)
    {
        $template = Template::findOrFail($id);
        $this->authorize('delete', $template);
        $this->abortIfOwnedByRepo($template);

        $template->delete();

        return $this->success([
            'message' => trans('messages.template.deleted'),
        ]);
    }

    /**
     * Formy: a system template whose content the repo owns is edited in the
     * repo, where it is reviewed; an edit here would be overwritten, or would
     * drift from the page.
     */
    private function abortIfOwnedByRepo(Template $template): void
    {
        abort_if(
            $template->creator_id === null && $this->contentFiles->isOwned($template->slug),
            409,
            trans('messages.template.owned_by_repo', ['slug' => $template->slug]),
        );
    }

    public function show(string $slug)
    {
        // Formy: an owned template is its file, whatever else has the slug.
        if (($owned = $this->servedOwnedTemplate($slug, false)) !== null) {
            abort_unless($owned['publicly_listed'] === true, 404);

            return response()->json($owned);
        }

        $template = Template::whereSlug($slug)->first();

        if ($template) {
            // An unlisted local record must not fall through to an upstream
            // template with the same slug.
            abort_unless(
                $template->publicly_listed || (Auth::check() && $template->creator_id === Auth::id()),
                404,
            );
            return response()->json($this->withCover((new FormTemplateResource($template))->resolve(request())));
        }

        // Formy: upstream only for a template whose page overlays it; any other
        // slug is answered here, without asking upstream.
        abort_unless($this->contentFiles->allowsUpstream($slug), 404);

        // Get prod template by slug and return first match (or null if not found)
        $prodTemplates = $this->getProdTemplates($slug);
        // Use array_values to reindex since filter() preserves original keys
        if (! empty($prodTemplates)) {
            return array_values($prodTemplates)[0];
        }

        abort(404);
    }
}
