<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Service\Employees\EmployeeStorage;
use Illuminate\Http\Request;

/**
 * Streams one employee-onboarding file to a browser that followed a signed
 * link. Only reached on disks that cannot presign (local development, tests);
 * production hands out S3 URLs. The signature covers the path and the name,
 * and the path must be an `employees/{workspace}/…` key. Never cached by a
 * shared cache.
 */
class EmployeeSignedFileController extends Controller
{
    private const TYPES = [
        'pdf' => 'application/pdf',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png' => 'image/png',
        'webp' => 'image/webp',
        'heic' => 'image/heic',
        'heif' => 'image/heif',
        'doc' => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'zip' => 'application/zip',
    ];

    public function show(Request $request, EmployeeStorage $storage)
    {
        $path = (string) $request->query('path', '');
        abort_unless($path !== '' && EmployeeStorage::isKey($path) && $storage->exists($path), 404);

        $stream = $storage->disk()->readStream($path);
        abort_unless(is_resource($stream), 404);

        $extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $headers = [
            'Content-Type' => self::TYPES[$extension] ?? 'application/octet-stream',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
            'Referrer-Policy' => 'no-referrer',
        ];

        $name = $request->query('name');
        if (is_string($name) && $name !== '') {
            $headers['Content-Disposition'] = EmployeeStorage::contentDisposition($name);
        } elseif (! isset(self::TYPES[$extension]) || in_array($extension, ['doc', 'docx', 'zip'], true)) {
            $headers['Content-Disposition'] = EmployeeStorage::contentDisposition(basename($path));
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
