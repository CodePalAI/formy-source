<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use GuzzleHttp\Psr7\StreamDecoratorTrait;
use GuzzleHttp\Psr7\Utils;
use Psr\Http\Message\StreamInterface;

/**
 * A download sink that takes at most $maxBytes. The write that would pass
 * the cap is refused (it writes nothing and returns 0), which makes curl
 * abort the transfer with a write error, so an oversized body stops
 * downloading as soon as it passes the cap.
 */
final class CappedSinkStream implements StreamInterface
{
    use StreamDecoratorTrait;

    public bool $exceeded = false;

    private int $written = 0;

    private StreamInterface $stream;

    public function __construct(private readonly int $maxBytes)
    {
        $this->stream = Utils::streamFor(Utils::tryFopen('php://temp', 'w+'));
    }

    public function write($string): int
    {
        if ($this->exceeded || $this->written + strlen($string) > $this->maxBytes) {
            $this->exceeded = true;

            return 0;
        }
        $this->written += strlen($string);

        return $this->stream->write($string);
    }
}
