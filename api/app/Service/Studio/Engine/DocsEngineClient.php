<?php

namespace App\Service\Studio\Engine;

use App\Service\Studio\Power\StudioPower;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The one way Laravel talks to the docs engine (`services/docs-engine`).
 *
 * Every call is JSON over the private network and carries one document (or a
 * small batch, for concordance). Files travel inline as base64 by default,
 * which works with every disk including local development; the `url`
 * transport sends presigned GET URLs instead when the disk can make them.
 *
 * Failures surface as {@see DocsEngineException} with a stable code. Only a
 * refused connection, a failed transfer (502) and a busy converter (503) are
 * retried, with a doubling pause that outlasts the DNS window of an engine
 * redeploy. A timeout is not retried: a second 270-second attempt would
 * outlive the worker waiting for it.
 *
 * Match, apply and forecast tell the engine how long the caller will wait
 * (`deadline_seconds`, engine 0.5.2): a little less than this side's own
 * timeout, so the engine gives up first — answering 504 `timeout` and
 * freeing its worker — instead of finishing work nobody is waiting for.
 *
 * Under the power switch ({@see StudioPower}), a call made while the engine
 * sleeps or is still starting wakes it and fails at once with
 * {@see StudioStartingException} rather than waiting out the retries; every
 * call counts as activity and as a call in flight, so Studio does not sleep
 * under it. In `fixed` the calls go out exactly as before. When it runs
 * several engines, each call goes to one picked at random and a retry to
 * another ({@see EngineAddresses}).
 */
class DocsEngineClient
{
    /** The engine version last seen, kept while the engine sleeps, deploys or not ({@see StudioPower::cache()}). */
    private const VERSION_LAST_KEY = 'studio:docs-engine-version:last';

    /**
     * Proposal review's caps (engine 0.5.3.5 refuses past them with
     * `review_limit` / `review_too_many_pages`): its calls share the engine's
     * workers with Document Studio, so this side never asks for more.
     */
    public const REVIEW_MAX_PAGES = 12;

    public const REVIEW_MAX_PAGE_DPI = 150;

    public const REVIEW_MAX_CROP_DPI = 300;

    /** Seconds the engine's deadline falls short of this side's timeout: the upload, and the answer's way back. */
    private const DEADLINE_MARGIN_SECONDS = 5;

    public function isConfigured(): bool
    {
        return trim((string) config('services.docs_engine.url')) !== '';
    }

    public function transport(): string
    {
        return config('services.docs_engine.transport') === 'url' ? 'url' : 'inline';
    }

    /** @return array<string, mixed> */
    public function healthz(): array
    {
        return $this->send('GET', '/healthz', [], 'healthz');
    }

    /**
     * The engine's version ("0.5.3.2", its build left off), asked at most
     * every five minutes; null when it cannot be reached, asked again after
     * half a minute.
     */
    public function version(): ?string
    {
        // Asleep or starting under the power switch: the version it last had,
        // without waking it or waiting for it.
        if (app(StudioPower::class)->engineState() !== StudioPower::READY) {
            try {
                $version = StudioPower::cache()->get(self::VERSION_LAST_KEY);
            } catch (Throwable) {
                $version = null;
            }

            return is_string($version) && $version !== '' ? explode('+', $version)[0] : null;
        }

        $version = Cache::get('studio:docs-engine-version');
        if (! is_string($version)) {
            try {
                $version = (string) ($this->healthz()['engine_version'] ?? '');
            } catch (DocsEngineException) {
                $version = '';
            }
            Cache::put('studio:docs-engine-version', $version, $version === '' ? now()->addSeconds(30) : now()->addMinutes(5));
            if ($version !== '') {
                try {
                    StudioPower::cache()->forever(self::VERSION_LAST_KEY, $version);
                } catch (Throwable) {
                    // Only what a sleeping engine's version reads.
                }
            }
        }

        return $version !== '' ? explode('+', $version)[0] : null;
    }

    /**
     * Whether an engine answers its health check right now: one quick try,
     * no retries, for the power switch to tell `starting` from `ready`.
     * Never throws.
     */
    public function probe(): bool
    {
        if (! $this->isConfigured()) {
            return false;
        }

        try {
            $config = (array) config('services.docs_engine');
            $token = trim((string) ($config['token'] ?? ''));
            $request = Http::baseUrl(rtrim((string) $config['url'], '/'))->acceptJson()->connectTimeout(1)->timeout(2);

            return ($token === '' ? $request : $request->withHeaders(['X-Docs-Engine-Token' => $token]))->get('/healthz')->successful();
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * Whether the engine closes a form's section with its own signer's row
     * (`sections[].signer`), from `studio.generate.section_signers_from`.
     */
    public function drawsSectionSigners(): bool
    {
        return $this->atLeast(config('studio.generate.section_signers_from'));
    }

    /**
     * Whether a rename takes a consonantal ו that opens the name single or
     * doubled ("הוועדה", "הועדה"), from `studio.plan.vav_renames_from`.
     */
    public function renamesEitherVav(): bool
    {
        return $this->atLeast(config('studio.plan.vav_renames_from'));
    }

    /**
     * Whether the engine draws a quick template's style (`header_layout`,
     * `logo_size`, `accent`, `font`, `numbering`, `section_boxes`,
     * `page_numbers`, `form_number`), from `studio.templates.style_from`.
     */
    public function drawsTemplateStyles(): bool
    {
        return $this->atLeast(config('studio.templates.style_from'));
    }

    /**
     * Whether the engine finds a file's header and footer, cuts them out, and
     * prints them as a template's (`header_image`, `footer_image`), from
     * `studio.templates.images_from`.
     */
    public function drawsTemplateImages(): bool
    {
        return $this->atLeast(config('studio.templates.images_from'));
    }

    /**
     * Whether generate in a Word template leaves out the blocks a person
     * marked to ignore, and prints those they marked the header or the
     * footer on every page (`remove_blocks`, `header_blocks`, `footer_blocks`).
     */
    public function actsOnTemplateParts(): bool
    {
        return $this->atLeast(config('studio.templates.part_kinds_from'));
    }

    /**
     * Whether generate in a Word template applies the roles a person gave its
     * parts (`roles`: a declaration, a signature block or fixed text) before
     * reading its own, from `studio.templates.roles_from`.
     */
    public function readsTemplateRoles(): bool
    {
        return $this->atLeast(config('studio.templates.roles_from'));
    }

    /**
     * Whether the engine moves a body block into a Word template's header or
     * footer without drawing it over the frame's own content, from
     * `studio.templates.frame_moves_from`.
     */
    public function movesBlocksToFrame(): bool
    {
        return $this->atLeast(config('studio.templates.frame_moves_from'));
    }

    /**
     * Whether the engine writes Arabic: an Arabic plan row changes the forms,
     * rather than only counting them. Null while its version is unknown (it
     * did not answer, {@see version()}): an engine down for a moment, or too
     * busy to answer, is not one that does not write Arabic.
     */
    public function writesArabic(): ?bool
    {
        return $this->knownAtLeast(config('studio.plan.arabic_write_from'));
    }

    /**
     * Where a file's header and footer are on one of its pages: the page as
     * an image, its size, and the bands at its top and bottom as fractions
     * of the page's height from its top (null where there is none).
     *
     * @return array<string, mixed>
     */
    public function analyzeBands(EngineFile $file, int $page, ?string $formCode = null, ?string $title = null, ?int $timeout = null): array
    {
        // A library form's known number and title, as the crop takes them, so what it
        // would take out (`candidates`) is found exactly; never for an uploaded file.
        return $this->send('POST', '/v1/bands/analyze', $file->payload($this->transport()) + ['page' => $page]
            + ($formCode === null ? [] : ['form_code' => $formCode])
            + ($title === null ? [] : ['title' => $title]), 'bands_analyze', $timeout);
    }

    /**
     * A page's header and footer bands cut out as pictures sharp enough to
     * print (300 dpi), each `{y0, y1}` as fractions of the page's height from
     * its top. Each picture carries where it was on its page, which the
     * engine prints it by: keep its bytes as they are. `remove` takes out
     * what belongs to the source alone (its page number, its form code and
     * its title: the ones given, when they are known) and says what it took
     * (`removed`).
     *
     * @param  array{y0: float, y1: float}|null  $header
     * @param  array{y0: float, y1: float}|null  $footer
     * @return array<string, mixed>
     */
    public function cropBands(EngineFile $file, int $page, ?array $header, ?array $footer, bool $remove = true, ?string $formCode = null, ?string $title = null, ?int $timeout = null): array
    {
        return $this->send('POST', '/v1/bands/crop', $file->payload($this->transport()) + [
            'page' => $page,
            'header' => $header,
            'footer' => $footer,
            'remove' => $remove,
        ] + ($formCode === null ? [] : ['form_code' => $formCode])
            + ($title === null ? [] : ['title' => $title]), 'bands_crop', $timeout);
    }

    /**
     * Whether the engine reads an organisation's own Word file as a template
     * (`/v1/template/analyze`, `insert_at`), from `studio.templates.word_from`.
     */
    public function hasWordTemplates(): bool
    {
        return $this->atLeast(config('studio.templates.word_from'));
    }

    /** Whether the engine converts an edited DOCX back to DOC, from `studio.exports.doc_from`. */
    public function convertsToDoc(): bool
    {
        return $this->atLeast(config('studio.exports.doc_from'));
    }

    /** Whether the engine is this version or later; never for no version. */
    private function atLeast(mixed $from): bool
    {
        return $this->knownAtLeast($from) ?? false;
    }

    /** Whether the engine is this version or later: null while its version is unknown, never for no version. */
    private function knownAtLeast(mixed $from): ?bool
    {
        if (! is_string($from) || $from === '') {
            return false;
        }
        $version = $this->version();

        return $version === null ? null : version_compare($version, $from, '>=');
    }

    /**
     * Metadata, health, a text excerpt and a first-page thumbnail.
     *
     * @return array<string, mixed>
     */
    public function inspect(EngineFile $file): array
    {
        return $this->send('POST', '/v1/inspect', $file->payload($this->transport()) + ['preview' => true], 'inspect');
    }

    /**
     * Variant frequencies for the given terms across several documents,
     * counted from the text each one yielded at inspection — no file is sent.
     *
     * @param  list<array{id: string, text: string}>  $inputs
     * @param  list<string>  $terms
     * @return array<string, mixed>
     */
    public function concordanceOfTexts(array $inputs, array $terms, int $maxContexts = 5): array
    {
        return $this->send('POST', '/v1/concordance', [
            'inputs' => array_values($inputs),
            'terms' => array_values(array_slice($terms, 0, 50)),
            'max_contexts' => $maxContexts,
        ], 'concordance');
    }

    /**
     * Every occurrence the plan would touch, with the replacement the
     * engine derives and whether it needs a decision.
     *
     * @return array<string, mixed>
     */
    public function match(EngineFile $file, array $plan, array $assets = [], ?int $timeout = null): array
    {
        return $this->send('POST', '/v1/match', $file->payload($this->transport()) + [
            'plan' => $plan,
            'assets' => (object) $assets,
            'deadline_seconds' => $this->deadline('match', $timeout),
        ], 'match', $timeout);
    }

    /**
     * Apply the plan with these per-occurrence decisions, grade the result,
     * and return it (inline) with before/after previews.
     *
     * With grade red, or when nothing changed, the engine returns no output
     * file; the caller keeps the base version.
     *
     * @param  array<string, string>  $decisions  occurrence id => replace|keep
     * @param  array<string, mixed>  $assets  asset id => {b64|url, alt_he}
     * @param  int|null  $timeout  seconds this call may take, when less than the configured limit
     * @return array<string, mixed>
     */
    public function apply(EngineFile $file, array $plan, array $decisions, array $assets = [], ?int $timeout = null): array
    {
        return $this->send('POST', '/v1/apply', $file->payload($this->transport()) + [
            'plan' => $plan,
            'decisions' => (object) $decisions,
            'previews' => true,
            'assets' => (object) $assets,
            'deadline_seconds' => $this->deadline('apply', $timeout),
        ], 'apply', $timeout);
    }

    /**
     * A dry run of the plan on a few documents (the engine takes up to 30):
     * the grade each would get and why, with no output written.
     *
     * @param  array<string, EngineFile>  $files  document id => file
     * @param  array<string, string>  $decisions
     * @param  array<string, mixed>  $assets
     * @return array<string, mixed>  {results: [{id, grade, reason_codes, note_codes, ...}], summary}
     */
    public function forecast(array $files, array $plan, array $decisions = [], array $assets = [], ?int $timeout = null): array
    {
        $inputs = [];
        foreach ($files as $id => $file) {
            $inputs[] = ['id' => (string) $id] + $file->payload($this->transport(), keep: false);
        }

        return $this->send('POST', '/v1/forecast', [
            'inputs' => $inputs,
            'plan' => $plan,
            'decisions' => (object) $decisions,
            'assets' => (object) $assets,
            'deadline_seconds' => $this->deadline('forecast', $timeout),
        ], 'forecast', $timeout);
    }

    /**
     * Where each phrase is on the page: `hits[] {phrase_key: "p{i}", page
     * (1-based), rects (PDF points, top-left origin), page_width_pt,
     * page_height_pt}`. A Word file is located in its PDF rendering.
     *
     * @param  list<string>  $phrases  up to 20
     * @return array<string, mixed>
     */
    public function locate(EngineFile $file, array $phrases, ?int $timeout = null): array
    {
        return $this->send('POST', '/v1/locate', $file->payload($this->transport()) + [
            'phrases' => array_values(array_slice($phrases, 0, 20)),
        ], 'locate', $timeout);
    }

    /**
     * The file in another format: `{format, output_b64}` (a PDF also says
     * `page_count` and `tagged`).
     *
     * @return array<string, mixed>
     */
    public function convert(EngineFile $file, string $to, bool $pdfua = true, ?int $timeout = null): array
    {
        return $this->send('POST', '/v1/convert', $file->payload($this->transport()) + [
            'to' => $to,
            'pdfua' => $pdfua,
        ], 'convert', $timeout);
    }

    /**
     * A Word template read for the template editor: its pages as images, the
     * parts on them (header, footer, declaration, signatures, fixed text)
     * with their boxes, and where a new form's content would best go.
     *
     * @return array<string, mixed>
     */
    public function analyzeTemplate(EngineFile $file, ?int $timeout = null): array
    {
        return $this->send('POST', '/v1/template/analyze', $file->payload($this->transport()) + [
            'previews' => true,
        ], 'template_analyze', $timeout);
    }

    /**
     * @param  list<int>  $pages
     * @param  array{0: float, 1: float, 2: float, 3: float}|null  $clip  a region of the page, in PDF points
     * @return array<string, mixed>
     */
    public function render(EngineFile $file, array $pages = [1], int $dpi = 110, ?array $clip = null): array
    {
        return $this->send('POST', '/v1/render', $file->payload($this->transport()) + [
            'pages' => array_values($pages),
            'dpi' => $dpi,
        ] + ($clip === null ? [] : ['clip' => array_values(array_map('floatval', $clip))]), 'render');
    }

    /**
     * R2: a new form from a template and a spec, as DOCX and PDF, with page
     * previews. A Word template travels as `template_*`; `$options` carries
     * where in it the form goes (`insert_at`).
     *
     * @param  array<string, mixed>  $assets
     * @param  array<string, mixed>  $options
     * @return array<string, mixed>
     */
    public function generate(?EngineFile $template, array $spec, array $assets = [], ?int $timeout = null, array $options = []): array
    {
        $payload = ['spec' => $spec, 'assets' => (object) $assets] + $options;

        if ($template !== null) {
            $payload += $template->payload($this->transport(), 'template');
            unset($payload['filename']);
        }

        return $this->send('POST', '/v1/generate', $payload, 'generate', $timeout);
    }

    /**
     * A proposal's pages for review: sizes, thumbnails, drawings of
     * `$renderPages` at `$dpi` (JPEG; `$trim` drops white margins, each
     * drawing then says the part of its page it covers as `clip`), and the
     * text layer in logical order.
     *
     * @param  list<int>|null  $renderPages  at most 12; null for the first 12
     * @return array<string, mixed>
     */
    public function reviewPrepare(EngineFile $file, int $dpi = 150, ?array $renderPages = null, int $thumbWidth = 160, int $quality = 82, bool $trim = false): array
    {
        return $this->send('POST', '/v1/review/prepare', $file->payload($this->transport()) + [
            'dpi' => min($dpi, self::REVIEW_MAX_PAGE_DPI),
            'image_format' => 'jpeg',
            'quality' => $quality,
            'thumb_width' => $thumbWidth,
            'words' => true,
            'trim' => $trim,
            'deadline_seconds' => $this->deadline('review_prepare', null),
        ] + ($renderPages === null ? [] : ['render_pages' => array_slice(array_values($renderPages), 0, self::REVIEW_MAX_PAGES)]), 'review_prepare');
    }

    /**
     * More pages of a proposal drawn at `$dpi` (JPEG), at most 12 per call.
     *
     * @param  list<int>  $pages
     * @return array<string, mixed>
     */
    public function reviewRender(EngineFile $file, array $pages, int $dpi = 150, int $quality = 82, bool $trim = false): array
    {
        return $this->send('POST', '/v1/review/render', $file->payload($this->transport()) + [
            'pages' => array_slice(array_values($pages), 0, self::REVIEW_MAX_PAGES),
            'dpi' => min($dpi, self::REVIEW_MAX_PAGE_DPI),
            'image_format' => 'jpeg',
            'quality' => $quality,
            'trim' => $trim,
            'deadline_seconds' => $this->deadline('review_render', null),
        ], 'review_render');
    }

    /**
     * Zoomed regions of a proposal's pages: `{id, page, bbox, dpi?, outline?}`,
     * boxes in 0..1000 of the displayed page; at most 40 per call.
     *
     * @param  list<array<string, mixed>>  $crops
     * @return array<string, mixed>
     */
    public function reviewCrops(EngineFile $file, array $crops, int $dpi = 300): array
    {
        $cap = self::REVIEW_MAX_CROP_DPI;

        return $this->send('POST', '/v1/review/crop', $file->payload($this->transport()) + [
            'crops' => array_map(static fn (array $crop) => isset($crop['dpi']) ? ['dpi' => min((int) $crop['dpi'], $cap)] + $crop : $crop, array_values($crops)),
            'dpi' => min($dpi, $cap),
            'image_format' => 'jpeg',
            'deadline_seconds' => $this->deadline('review_crop', null),
        ], 'review_crop');
    }

    /**
     * Evaluation tooling: the PDF with white rectangles painted over regions
     * (`{page, bbox}` in 0..1000), the way an incomplete proposal looks.
     *
     * @param  list<array{page: int, bbox: list<float|int>}>  $rects
     * @return array<string, mixed>  {output_b64, page_count}
     */
    public function reviewWhiteout(EngineFile $file, array $rects): array
    {
        return $this->send('POST', '/v1/review/whiteout', $file->payload($this->transport()) + [
            'rects' => array_values($rects),
            'deadline_seconds' => $this->deadline('review_whiteout', null),
        ], 'review_whiteout');
    }

    /**
     * @return array<string, mixed>
     */
    private function send(string $method, string $path, array $payload, string $endpoint, ?int $timeout = null): array
    {
        if (! $this->isConfigured()) {
            throw DocsEngineException::notConfigured();
        }

        $power = $endpoint === 'healthz' ? null : app(StudioPower::class);
        if ($power !== null && $power->engineState() !== StudioPower::READY) {
            $power->wakeSoon('engine:' . $endpoint);

            throw new StudioStartingException($endpoint);
        }

        $call = $power?->callStarted();
        try {
            try {
                $response = $this->request($endpoint, $timeout)->send($method, $path, $method === 'GET' ? [] : ['json' => $payload]);
            } catch (ConnectionException $exception) {
                // No engine left to answer: the power switch had just let it
                // sleep, or it is starting again. Woken, and said so.
                if ($power !== null && $power->engineGone()) {
                    $power->wakeSoon('engine:' . $endpoint);

                    throw new StudioStartingException($endpoint);
                }

                $this->report($endpoint, null, $exception->getMessage());

                throw DocsEngineException::unavailable($endpoint, $exception);
            } catch (RequestException $exception) {
                $response = $exception->response;
            }

            if ($power !== null && in_array($response->status(), [502, 503], true) && $power->engineGone()) {
                $power->wakeSoon('engine:' . $endpoint);

                throw new StudioStartingException($endpoint);
            }

            return $this->decode($endpoint, $response);
        } finally {
            $power?->callFinished($call);
            if ($method !== 'GET') {
                self::collectRequestGarbage();
            }
        }
    }

    /**
     * Frees the request just sent. Laravel's PendingRequest refers to itself
     * (its before-sending closure is bound to it, and it keeps the request it
     * sent), so once a call returns it is garbage that only PHP's cycle
     * collector frees, and that runs only after 10,000 possible cycles. Until
     * then each call's body stays in memory — every file it carried, base64-
     * encoded, plus its JSON — so a worker making a few calls with files
     * inline ran out of memory on the next one (FORMY-PHP-4X: two ~5 MB
     * forecast calls, then out of 128 MB encoding the third). Collecting
     * costs well under a millisecond next to an engine call.
     */
    private static function collectRequestGarbage(): void
    {
        gc_collect_cycles();
    }

    /** Seconds a call to this endpoint waits: the caller's limit when lower than the configured one. */
    private function timeout(string $endpoint, ?int $timeout): int
    {
        return max(1, min($timeout ?? PHP_INT_MAX, (int) (((array) config('services.docs_engine.timeouts', []))[$endpoint] ?? 60)));
    }

    /** What the engine is told it has: within its 1–3600 seconds, short of this side's wait. */
    private function deadline(string $endpoint, ?int $timeout): int
    {
        return min(3600, max(1, $this->timeout($endpoint, $timeout) - self::DEADLINE_MARGIN_SECONDS));
    }

    private function request(string $endpoint, ?int $timeout = null): PendingRequest
    {
        $config = (array) config('services.docs_engine');
        $token = trim((string) ($config['token'] ?? ''));
        $url = rtrim((string) $config['url'], '/');
        $engines = self::engines($url);
        $pinned = $engines === null ? null : $engines['addresses'][array_rand($engines['addresses'])];

        $request = Http::baseUrl($url)
            ->acceptJson()
            ->asJson()
            ->connectTimeout(max(1, (int) ($config['connect_timeout'] ?? 5)))
            ->timeout($this->timeout($endpoint, $timeout))
            ->retry(
                self::backoff(max(0, (int) ($config['retries'] ?? 4)), max(0, (int) ($config['retry_sleep_ms'] ?? 1000))),
                0,
                // Only failures that cost nothing to repeat: a refused
                // connection, a failed transfer (502) or a busy converter
                // (503). A timeout — ours or the engine's 504 — already spent
                // most of the worker's budget, and a second one would be killed.
                // With several engines, the repeat goes to another one.
                static function (Throwable $exception, PendingRequest $request) use ($engines, &$pinned): bool {
                    if ($exception instanceof ConnectionException) {
                        $retry = ! str_contains(strtolower($exception->getMessage()), 'timed out');
                    } else {
                        $retry = $exception instanceof RequestException
                            && in_array($exception->response->status(), [502, 503], true);
                    }

                    if ($retry && $engines !== null && $pinned !== null) {
                        $pinned = self::another($engines, $pinned);
                        $request->withOptions(self::pinTo($engines, $pinned));
                    }

                    return $retry;
                },
                throw: false,
            );

        if ($engines !== null && $pinned !== null) {
            $request->withOptions(self::pinTo($engines, $pinned));
        }

        return $token === '' ? $request : $request->withHeaders(['X-Docs-Engine-Token' => $token]);
    }

    /**
     * The engines behind the URL when the power switch can run several (on
     * ECS, where the URL's Cloud Map name has an A record per engine) and
     * more than one answers to it now; null otherwise, and the call goes out
     * exactly as it did with one engine.
     *
     * @return array{host: string, port: int, addresses: non-empty-list<string>}|null
     */
    private static function engines(string $url): ?array
    {
        if (trim((string) config('studio_power.cluster')) === '') {
            return null;
        }

        $parts = parse_url($url);
        $host = is_array($parts) ? (string) ($parts['host'] ?? '') : '';
        if ($host === '') {
            return null;
        }

        $addresses = app(EngineAddresses::class)->resolve($host);
        if (count($addresses) < 2) {
            return null;
        }

        return [
            'host' => $host,
            'port' => (int) ($parts['port'] ?? (($parts['scheme'] ?? 'http') === 'https' ? 443 : 80)),
            'addresses' => $addresses,
        ];
    }

    /**
     * An engine other than the one that just failed, from a fresh lookup (an
     * engine that stopped has left the record within its 10-second TTL).
     *
     * @param  array{host: string, port: int, addresses: non-empty-list<string>}  $engines
     */
    private static function another(array $engines, string $failed): string
    {
        $fresh = app(EngineAddresses::class)->resolve($engines['host']);
        $others = array_values(array_diff($fresh !== [] ? $fresh : $engines['addresses'], [$failed]));

        return $others === [] ? $failed : $others[array_rand($others)];
    }

    /**
     * Connects to that engine while the URL, and so the Host header, stays
     * the same. curl keeps connections made this way apart, so a reused
     * connection never lands on a different engine.
     *
     * @param  array{host: string, port: int, addresses: non-empty-list<string>}  $engines
     * @return array<string, mixed>
     */
    private static function pinTo(array $engines, string $address): array
    {
        return ['curl' => [CURLOPT_CONNECT_TO => ["{$engines['host']}:{$engines['port']}:{$address}:{$engines['port']}"]]];
    }

    /**
     * Waits between attempts, doubling from the base: 1, 2, 4, 8 seconds by
     * default — about fifteen seconds in all, enough to ride out the DNS
     * window while the engine redeploys.
     *
     * @return list<int>
     */
    private static function backoff(int $retries, int $baseMs): array
    {
        if ($retries <= 0) {
            return [];
        }

        return array_map(static fn (int $attempt) => $baseMs * (2 ** $attempt), range(0, $retries - 1));
    }

    /**
     * @return array<string, mixed>
     */
    private function decode(string $endpoint, Response $response): array
    {
        $body = $response->json();

        if (! $response->successful()) {
            $this->report($endpoint, $response->status(), is_array($body) ? json_encode($body['error'] ?? $body['detail'] ?? $body) : null);

            throw DocsEngineException::fromResponse($endpoint, $response->status(), $body);
        }

        if (! is_array($body) || array_is_list($body) && $body !== []) {
            throw DocsEngineException::invalidResponse($endpoint, 'expected a JSON object');
        }

        return $body;
    }

    private function report(string $endpoint, ?int $status, ?string $detail): void
    {
        Log::warning('Docs engine call failed', [
            'endpoint' => $endpoint,
            'status' => $status,
            'detail' => $detail === null ? null : mb_substr($detail, 0, 500),
        ]);
    }
}
