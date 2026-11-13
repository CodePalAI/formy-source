<?php

namespace App\Service\Mcp\Http;

use App\Http\Middleware\AcceptsJsonMiddleware;
use Illuminate\Http\Request;
use SensitiveParameter;
use Symfony\Component\HttpFoundation\AcceptHeader;
use Symfony\Component\HttpFoundation\AcceptHeaderItem;
use Symfony\Component\HttpFoundation\HeaderBag;
use Symfony\Component\HttpFoundation\HeaderUtils;
use WeakReference;

final readonly class McpArtifactRequest
{
    public const MAX_HEADER_BYTES = 16_384;

    public const MAX_FIELD_BYTES = 4_096;

    public const MAX_HEADER_FIELDS = 64;

    public const MAX_ACCEPT_BYTES = 1_024;

    public const MAX_ACCEPT_RANGES = 16;

    public const MAX_TARGET_BYTES = 1_024;

    private const SINGULAR = ['accept', 'authorization', 'host', 'origin', 'content-length', 'content-type', 'content-encoding'];

    private const FORBIDDEN = ['range', 'if-range', 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since', 'transfer-encoding', 'x-http-method-override'];

    private function __construct(
        private WeakReference $request,
        private string $serverFingerprint,
        private string $headerFingerprint,
        private ?string $originalAccept,
        private AcceptHeader $accepted,
        public ?string $origin,
    ) {
    }

    public static function capture(#[SensitiveParameter] Request $request): self
    {
        if ($request->attributes->has(AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE)) {
            throw new McpArtifactHttpException(503);
        }

        $headers = self::headers($request->headers);
        $original = self::headers(new HeaderBag($request->server->getHeaders()));
        if ($headers !== $original) {
            throw new McpArtifactHttpException(503);
        }
        self::validateShape($request, $headers);
        $accept = $headers['accept'][0] ?? null;

        return new self(
            WeakReference::create($request),
            self::serverFingerprint($request, $original),
            self::fingerprint($headers),
            $accept,
            self::parseAccept($accept),
            $headers['origin'][0] ?? null,
        );
    }

    public function assertCurrent(#[SensitiveParameter] Request $request): void
    {
        if ($this->request->get() !== $request) {
            throw new McpArtifactHttpException(503);
        }

        $original = self::headers(new HeaderBag($request->server->getHeaders()));
        if (! hash_equals($this->serverFingerprint, self::serverFingerprint($request, $original))) {
            throw new McpArtifactHttpException(503);
        }
        $current = clone $request->headers;
        if ($request->attributes->has(AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE)) {
            if ($request->attributes->get(AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE) !== $this->originalAccept
                || $current->all('Accept') !== ['application/json']) {
                throw new McpArtifactHttpException(503);
            }
            if ($this->originalAccept === null) {
                $current->remove('Accept');
            } else {
                $current->set('Accept', $this->originalAccept);
            }
        }
        $headers = self::headers($current);
        if (! hash_equals($this->headerFingerprint, self::fingerprint($headers))) {
            throw new McpArtifactHttpException(503);
        }
        self::validateShape($request, $headers);
    }

    public function accepts(string $mediaType): bool
    {
        $match = $this->accepted->get($mediaType);

        return $match !== null && $match->getQuality() > 0;
    }

    private static function validateShape(#[SensitiveParameter] Request $request, array $headers): void
    {
        if (isset($headers['x-http-method-override']) || $request->method() !== $request->getRealMethod()) {
            throw new McpArtifactHttpException(400);
        }
        if ($request->getRealMethod() !== 'GET') {
            throw new McpArtifactHttpException(405);
        }
        foreach (self::FORBIDDEN as $name) {
            if (isset($headers[$name])) {
                throw new McpArtifactHttpException(400);
            }
        }
        foreach (self::SINGULAR as $name) {
            if (isset($headers[$name]) && count($headers[$name]) !== 1) {
                throw new McpArtifactHttpException(400);
            }
        }
        $uri = $request->server->get('REQUEST_URI');
        if (! is_string($uri) || strlen($uri) > self::MAX_TARGET_BYTES
            || str_contains($uri, '?') || str_contains($uri, '#')
            || $request->server->get('QUERY_STRING', '') !== '' || $request->query->count() !== 0
            || $request->request->count() !== 0 || $request->files->count() !== 0) {
            throw new McpArtifactHttpException(400);
        }
        $length = $headers['content-length'][0] ?? null;
        if ($length !== null && $length !== '0') {
            throw new McpArtifactHttpException(preg_match('/\A[1-9][0-9]*\z/D', $length) === 1 ? 413 : 400);
        }
        $encoding = $headers['content-encoding'][0] ?? null;
        if ($encoding !== null && strtolower($encoding) !== 'identity') {
            throw new McpArtifactHttpException(415);
        }

        $content = $request->getContent(asResource: true);
        if (! is_resource($content)) {
            throw new McpArtifactHttpException(400);
        }
        $byte = fread($content, 1);
        if ($byte === false) {
            throw new McpArtifactHttpException(400);
        }
        if ($byte !== '') {
            throw new McpArtifactHttpException(413);
        }
    }

    /** @return array<string,list<string>> */
    private static function headers(#[SensitiveParameter] HeaderBag $bag): array
    {
        $headers = $bag->all();
        $bytes = 0;
        $fields = 0;
        foreach ($headers as $name => $values) {
            if (preg_match('/\A[!#$%&\'*+.^_`|~0-9a-z-]+\z/iD', $name) !== 1 || $values === []) {
                throw new McpArtifactHttpException(400);
            }
            foreach ($values as $value) {
                if (! is_string($value) || preg_match('/[\x00-\x08\x0a-\x1f\x7f]/', $value) === 1) {
                    throw new McpArtifactHttpException(400);
                }
                $size = strlen($name) + strlen($value);
                $bytes += $size + 4;
                if ($size > self::MAX_FIELD_BYTES || $bytes > self::MAX_HEADER_BYTES || ++$fields > self::MAX_HEADER_FIELDS) {
                    throw new McpArtifactHttpException(431);
                }
            }
        }
        ksort($headers);

        return $headers;
    }

    private static function parseAccept(?string $value): AcceptHeader
    {
        if ($value === null) {
            return AcceptHeader::fromString('*/*');
        }
        if (strlen($value) > self::MAX_ACCEPT_BYTES) {
            throw new McpArtifactHttpException(431);
        }
        $token = '[!#$%&\'*+.^_`|~0-9A-Za-z-]+';
        $quoted = '"(?:[\x20\x21\x23-\x5b\x5d-\x7e]|\\\\[\x20-\x7e])*"';
        $parameter = '[ \t]*;[ \t]*'.$token.'[ \t]*=[ \t]*(?:'.$token.'|'.$quoted.')';
        $range = '[ \t]*'.$token.'\/(?:'.$token.')(?:'.$parameter.')*[ \t]*';
        if (preg_match('/\A'.$range.'(?:,'.$range.')*\z/D', $value) !== 1) {
            throw new McpArtifactHttpException(400);
        }

        $ranges = HeaderUtils::split($value, ',;=');
        if (count($ranges) > self::MAX_ACCEPT_RANGES) {
            throw new McpArtifactHttpException(431);
        }
        $items = [];
        $seen = [];
        foreach ($ranges as $parts) {
            $media = strtolower(array_shift($parts)[0]);
            if (str_starts_with($media, '*/') && $media !== '*/*') {
                throw new McpArtifactHttpException(400);
            }
            $attributes = [];
            foreach ($parts as $part) {
                $name = strtolower($part[0]);
                if (count($part) !== 2 || array_key_exists($name, $attributes)
                    || ($name === 'q' && preg_match('/\A(?:0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)\z/D', $part[1]) !== 1)) {
                    throw new McpArtifactHttpException(400);
                }
                $attributes[$name] = HeaderUtils::unquote($part[1]);
            }
            $identity = array_map('strtolower', $attributes);
            unset($identity['q']);
            ksort($identity);
            $key = $media.serialize($identity);
            if (isset($seen[$key])) {
                throw new McpArtifactHttpException(400);
            }
            $seen[$key] = true;
            $items[] = new AcceptHeaderItem($media, $attributes);
        }

        return new AcceptHeader($items);
    }

    private static function serverFingerprint(#[SensitiveParameter] Request $request, array $headers): string
    {
        return self::fingerprint([
            $request->server->get('REQUEST_METHOD'),
            $request->server->get('REQUEST_URI'),
            $request->server->get('QUERY_STRING', ''),
            $headers,
        ]);
    }

    private static function fingerprint(#[SensitiveParameter] array $values): string
    {
        return hash('sha256', serialize($values));
    }
}
