<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Service\Security\PublicWebhookUrl;
use Closure;
use GuzzleHttp\Handler\CurlHandler;
use Illuminate\Http\Client\Factory as HttpFactory;
use Psr\Http\Message\ResponseInterface;
use Throwable;

/**
 * Images a form shows from outside Formy's storage (a cover or logo picked
 * from Unsplash, a URL pasted into an image block, a workspace brand logo on
 * the owner's site), fetched here and inlined as data: URLs, so the PDF
 * prints them. The renderer loads only Formy's own storage (PdfRenderPolicy),
 * and is not widened for them.
 *
 * The fetch is the server's own, so it is held to what a webhook is: https
 * only, no credentials in the URL, every hop's address resolved and refused
 * unless public (no private, loopback or link-local address), at most
 * MAX_REDIRECTS redirects, each checked the same way, a size cap per image
 * and for the whole form, and only bytes that decode as an image.
 *
 * It always goes through curl (never Guzzle's PHP-stream handler, which
 * Guzzle picks for a streamed request while allow_url_fopen is on). Only curl
 * honours the CURLOPT_RESOLVE pin to the checked address, and only curl's
 * timeout bounds the whole request: the stream handler's applies to each
 * read, so a host that sends a byte every few seconds would hold the worker
 * for good. Each request's timeout is the smaller of timeout_seconds and
 * what is left of one deadline for the whole document (deadline_seconds), so
 * twelve slow images cannot add up either. The body goes to a sink that stops
 * the download once it passes the cap.
 *
 * An image that fails any of that prints nothing in its place, and is logged
 * (PdfOutsideImageDropped).
 */
class PdfOutsideImageInliner
{
    public const MAX_REDIRECTS = 3;

    /** @var Closure(string): array<string, mixed> */
    private Closure $requestOptions;

    /** @var Closure(): float Monotonic seconds. */
    private Closure $clock;

    /** @var callable The Guzzle handler every request goes through. */
    private $handler;

    /**
     * @param  (Closure(string): array<string, mixed>)|null  $requestOptions  The Guzzle options pinning a URL
     *                                                                            to its checked address; throws
     *                                                                            when the URL may not be fetched.
     * @param  (Closure(): float)|null  $clock  Monotonic seconds, for the document's deadline.
     * @param  callable|null  $handler  The Guzzle handler; curl unless a test swaps it.
     */
    public function __construct(
        private readonly HttpFactory $http,
        private readonly SubmissionPdfImageOptimizer $images,
        ?Closure $requestOptions = null,
        ?Closure $clock = null,
        ?callable $handler = null,
    ) {
        $this->requestOptions = $requestOptions ?? fn (string $url) => PublicWebhookUrl::requestOptionsPublicOnly($url);
        $this->clock = $clock ?? fn (): float => hrtime(true) / 1e9;
        $this->handler = $handler ?? new CurlHandler();
    }

    /**
     * The form array with every outside image it prints inlined, or emptied
     * when it cannot be.
     *
     * @param  array<string, mixed>  $form  FormResource output, brand applied.
     * @return array<string, mixed>
     */
    public function inline(array $form): array
    {
        if (! (bool) config('pdf.outside_images.enabled', true)) {
            return $form;
        }
        $slots = $this->slots($form);
        if ($slots === []) {
            return $form;
        }

        $budget = max(0, (int) config('pdf.outside_images.total_budget_bytes'));
        $maxImages = max(0, (int) config('pdf.outside_images.max_images'));
        $share = $budget > 0 ? max(64 * 1024, intdiv($budget, max(1, count(array_unique(array_column($slots, 'url')))))) : PHP_INT_MAX;
        $used = 0;
        $fetched = [];
        $deadline = ($this->clock)() + max(1, (float) config('pdf.outside_images.deadline_seconds', 15));
        foreach ($slots as $slot) {
            $url = $slot['url'];
            if (! array_key_exists($url, $fetched)) {
                if (count($fetched) >= $maxImages || ($budget > 0 && $used >= $budget)) {
                    $fetched[$url] = ['', 'limit'];
                } else {
                    $fetched[$url] = $this->dataUrl($url, $share, $deadline);
                    $used += intdiv(strlen($fetched[$url][0]) * 3, 4);
                }
                if ($fetched[$url][0] === '') {
                    PdfLog::warning('PdfOutsideImageDropped', 'An outside image in a PDF could not be inlined; the PDF prints without it.', [
                        'reason' => $fetched[$url][1],
                        'host' => PdfLog::hostOf($url),
                        'slot' => $slot['kind'],
                        'form_id' => $form['id'] ?? null,
                    ]);
                }
            }
            data_set($form, $slot['path'], $fetched[$url][0]);
        }

        return $form;
    }

    /**
     * Where the form keeps an image the PDF prints, for every one that is an
     * outside URL.
     *
     * @return list<array{path: string, url: string, kind: string}>
     */
    private function slots(array $form): array
    {
        $candidates = [
            ['path' => 'logo_picture', 'kind' => 'logo'],
            ['path' => 'cover_picture', 'kind' => 'cover'],
            ['path' => 'pdf_settings.letterhead.image', 'kind' => 'letterhead'],
        ];
        foreach ((array) ($form['properties'] ?? []) as $index => $property) {
            if (is_array($property) && array_key_exists('image_block', $property)) {
                $candidates[] = ['path' => "properties.{$index}.image_block", 'kind' => 'image_block'];
            }
        }

        $slots = [];
        foreach ($candidates as $candidate) {
            $value = data_get($form, $candidate['path']);
            if (is_string($value) && ($url = trim($value)) !== '' && $this->isOutside($url)) {
                $slots[] = $candidate + ['url' => $url];
            }
        }

        return $slots;
    }

    private function isOutside(string $url): bool
    {
        return preg_match('#^https?://#i', $url) === 1 && ! PdfRenderPolicy::allowsUrl($url);
    }

    /**
     * @return array{0: string, 1: string} The data: URL ('' when dropped) and why it was dropped.
     */
    private function dataUrl(string $url, int $share, float $deadline): array
    {
        $maxBytes = max(1, (int) config('pdf.outside_images.max_bytes'));
        $timeout = max(1, (float) config('pdf.outside_images.timeout_seconds'));
        $sink = null;
        try {
            for ($hop = 0; $hop <= self::MAX_REDIRECTS; $hop++) {
                if (strtolower((string) parse_url($url, PHP_URL_SCHEME)) !== 'https') {
                    return ['', 'not_https'];
                }
                if ($deadline - ($this->clock)() <= 0) {
                    return ['', 'deadline'];
                }
                try {
                    $options = ($this->requestOptions)($url);
                } catch (Throwable) {
                    return ['', 'address_refused'];
                }
                // Measured after the address lookup, which takes time of its
                // own. Guzzle hands curl whole milliseconds, and curl reads 0
                // as no limit at all, so less than one left is the deadline.
                $waitMs = (int) floor(min($timeout, $deadline - ($this->clock)()) * 1000);
                if ($waitMs < 1) {
                    return ['', 'deadline'];
                }
                $wait = $waitMs / 1000;
                $sink = new CappedSinkStream($maxBytes);
                $response = $this->http
                    ->setHandler($this->handler)
                    ->withOptions($options + [
                        'allow_redirects' => false,
                        'sink' => $sink,
                        'on_headers' => function (ResponseInterface $headers) use ($maxBytes): void {
                            if ((int) $headers->getHeaderLine('Content-Length') > $maxBytes) {
                                throw new PdfOutsideImageTooLarge();
                            }
                        },
                    ])
                    ->connectTimeout($wait)
                    ->timeout($wait)
                    ->withHeaders(['Accept' => 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.8'])
                    ->get($url);

                if ($response->redirect()) {
                    $location = (string) $response->header('Location');
                    if ($location === '') {
                        return ['', 'redirect'];
                    }
                    $url = (string) \GuzzleHttp\Psr7\UriResolver::resolve(new \GuzzleHttp\Psr7\Uri($url), new \GuzzleHttp\Psr7\Uri($location));

                    continue;
                }
                if (! $response->successful()) {
                    return ['', 'status_'.$response->status()];
                }
                $bytes = $response->body();
                if ((int) $response->header('Content-Length') > $maxBytes || strlen($bytes) > $maxBytes) {
                    return ['', 'too_large'];
                }
                $dataUrl = $this->images->printableDataUrl($bytes, $share);

                if ($dataUrl === null) {
                    return ['', $this->images->tooManyPixels($bytes) ? 'too_many_pixels' : 'not_an_image'];
                }

                return [$dataUrl, ''];
            }

            return ['', 'redirects'];
        } catch (Throwable $e) {
            $tooLarge = $sink?->exceeded === true;
            for ($cause = $e; $cause !== null && ! $tooLarge; $cause = $cause->getPrevious()) {
                $tooLarge = $cause instanceof PdfOutsideImageTooLarge;
            }

            return ['', $tooLarge ? 'too_large' : (($deadline - ($this->clock)()) <= 0 ? 'deadline' : 'fetch_failed')];
        }
    }
}
