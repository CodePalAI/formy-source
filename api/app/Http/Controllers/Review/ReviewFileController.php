<?php

namespace App\Http\Controllers\Review;

use App\Http\Controllers\Controller;
use App\Service\Review\ReviewStorage;
use App\Service\Storage\ContentDispositionBuilder;
use Illuminate\Http\Request;

/**
 * Streams one review file to a browser that followed a signed link.
 *
 * Only reached on disks that cannot presign (local development, tests);
 * production hands out S3 URLs. The signature covers the path, and the path
 * must sit under `review/`. The PDF is shown inline — the review page draws
 * it with pdf.js — and is never cached by a shared cache.
 */
class ReviewFileController extends Controller
{
    private const TYPES = [
        'pdf' => 'application/pdf',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png' => 'image/png',
    ];

    public function show(Request $request, ReviewStorage $storage)
    {
        $path = ReviewStorage::decodePath((string) $request->query('path', ''));
        abort_if($path === null || ! $storage->exists($path), 404);

        $stream = $storage->disk()->readStream($path);
        abort_unless(is_resource($stream), 404);

        $extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $headers = [
            'Content-Type' => self::TYPES[$extension] ?? 'application/octet-stream',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ];

        $name = $request->query('name');
        if (is_string($name) && $name !== '') {
            $headers['Content-Disposition'] = ContentDispositionBuilder::attachment($name);
        }

        return response()->stream(function () use ($stream) {
            try {
                fpassthru($stream);
            } finally {
                fclose($stream);
            }
        }, 200, $headers);
    }
}
