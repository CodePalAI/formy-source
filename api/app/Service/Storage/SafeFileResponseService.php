<?php

namespace App\Service\Storage;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SafeFileResponseService
{
    public function serve(string $path, ?string $downloadName = null): StreamedResponse
    {
        $stream = Storage::readStream($path);

        abort_if($stream === false, 404, trans('messages.form.file_not_found'));

        $mimeType = Storage::mimeType($path) ?: 'application/octet-stream';
        $headers = [
            'Content-Type' => $mimeType,
            'Content-Security-Policy' => "default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
            'X-Content-Type-Options' => 'nosniff',
            'X-Frame-Options' => 'DENY',
        ];

        // Audio assets are played inline by the nf-audio block's player, so they
        // must be served like images rather than forced into a download. The
        // response still carries `nosniff` and a `script-src 'none'; sandbox`
        // CSP, so an inline media type cannot be reinterpreted as active
        // content.
        if (!AudioMimeTypes::isInlineServable($mimeType)) {
            $headers['Content-Disposition'] = ContentDispositionBuilder::attachment($downloadName ?? basename($path));
        }

        $size = $this->sizeOf($path);

        // Without a known length a media element cannot work out how long the
        // clip is: it reports `duration: Infinity`, which leaves the nf-audio
        // seek bar disabled and the timestamps pinned at 0:00 for any file that
        // carries no duration header of its own. Advertising byte ranges also
        // lets the browser seek by refetching instead of buffering to the point
        // it wants.
        if ($size === null) {
            return $this->stream($stream, 200, $headers);
        }

        $headers['Accept-Ranges'] = 'bytes';
        $range = $this->parseRange(request(), $size);

        if ($range === false) {
            if (is_resource($stream)) {
                fclose($stream);
            }

            return $this->stream(null, 416, $headers + [
                'Content-Range' => 'bytes */' . $size,
                'Content-Length' => '0',
            ]);
        }

        if ($range === null) {
            $headers['Content-Length'] = (string) $size;

            return $this->stream($stream, 200, $headers);
        }

        [$start, $end] = $range;
        $headers['Content-Range'] = sprintf('bytes %d-%d/%d', $start, $end, $size);
        $headers['Content-Length'] = (string) ($end - $start + 1);

        return $this->stream($stream, 206, $headers, $start, $end - $start + 1);
    }

    private function sizeOf(string $path): ?int
    {
        try {
            $size = Storage::size($path);
        } catch (\Throwable) {
            return null;
        }

        return is_int($size) && $size >= 0 ? $size : null;
    }

    /**
     * @return array{0:int,1:int}|null|false null when no range was requested,
     *                                       false when it cannot be satisfied.
     */
    private function parseRange(?Request $request, int $size): array|null|false
    {
        $header = $request?->headers->get('Range');

        if (!is_string($header) || $header === '') {
            return null;
        }

        // Only a single `bytes=` range is supported; a multipart response buys
        // nothing for media playback.
        if (!preg_match('/^bytes=(\d*)-(\d*)$/', trim($header), $matches)) {
            return null;
        }

        [, $rawStart, $rawEnd] = $matches;

        if ($rawStart === '' && $rawEnd === '') {
            return null;
        }

        if ($rawStart === '') {
            $length = (int) $rawEnd;

            if ($length <= 0) {
                return false;
            }

            $start = max(0, $size - $length);
            $end = $size - 1;
        } else {
            $start = (int) $rawStart;
            $end = $rawEnd === '' ? $size - 1 : (int) $rawEnd;
        }

        if ($size === 0 || $start >= $size || $start > $end) {
            return false;
        }

        return [$start, min($end, $size - 1)];
    }

    /**
     * @param resource|null $stream
     */
    private function stream($stream, int $status, array $headers, int $offset = 0, ?int $length = null): StreamedResponse
    {
        return response()->stream(function () use ($stream, $offset, $length) {
            if (!is_resource($stream)) {
                return;
            }

            try {
                $this->skipTo($stream, $offset);

                if ($length === null) {
                    fpassthru($stream);

                    return;
                }

                $remaining = $length;

                while ($remaining > 0 && !feof($stream)) {
                    $chunk = fread($stream, (int) min(8192, $remaining));

                    if ($chunk === false || $chunk === '') {
                        break;
                    }

                    echo $chunk;
                    $remaining -= strlen($chunk);
                }
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
        }, $status, $headers);
    }

    /**
     * @param resource $stream
     */
    private function skipTo($stream, int $offset): void
    {
        if ($offset <= 0) {
            return;
        }

        if (@fseek($stream, $offset) === 0) {
            return;
        }

        // Remote adapters can hand back a non-seekable stream; read forward.
        $remaining = $offset;

        while ($remaining > 0 && !feof($stream)) {
            $chunk = fread($stream, (int) min(8192, $remaining));

            if ($chunk === false || $chunk === '') {
                break;
            }

            $remaining -= strlen($chunk);
        }
    }
}
