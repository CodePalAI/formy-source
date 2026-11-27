<?php

namespace App\Http\Controllers\Studio;

use App\Http\Controllers\Controller;
use App\Service\Storage\ContentDispositionBuilder;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Request;

/**
 * Streams one studio file to a browser that followed a signed link.
 *
 * Only reached on disks that cannot presign (local development, tests);
 * production hands out S3 URLs instead. The signature covers the path, so a
 * link cannot be edited to reach another file, and the path must be a studio
 * key ({@see StudioStorage::isStudioKey()}), so it cannot reach anything that
 * is not a studio file.
 */
class StudioFileController extends Controller
{
    private const TYPES = [
        'pdf' => 'application/pdf',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'doc' => 'application/msword',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'zip' => 'application/zip',
        'csv' => 'text/csv; charset=UTF-8',
    ];

    private const PICTURES = ['png', 'jpg', 'jpeg'];

    public function show(Request $request, StudioStorage $storage)
    {
        $path = StudioStorage::decodePath((string) $request->query('path', ''));
        abort_if($path === null || ! $storage->exists($path), 404);

        $stream = $storage->disk()->readStream($path);
        abort_unless(is_resource($stream), 404);

        $extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $name = $request->query('name');
        $headers = [
            'Content-Type' => self::TYPES[$extension] ?? 'application/octet-stream',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, max-age=300',
        ];

        // A picture (a page, a logo: PNG or JPG) is shown where it is; anything else is downloaded.
        if (is_string($name) && $name !== '') {
            $headers['Content-Disposition'] = ContentDispositionBuilder::attachment($name);
        } elseif (! in_array($extension, self::PICTURES, true)) {
            $headers['Content-Disposition'] = ContentDispositionBuilder::attachment(basename($path));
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
