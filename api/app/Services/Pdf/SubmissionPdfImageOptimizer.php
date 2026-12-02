<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\Form;
use App\Service\Storage\FileUploadPathService;
use GdImage;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Formy PDF feature — shrink uploaded photos before they reach the document.
 *
 * The headless browser embeds a source image verbatim: a 1.9MB phone photo
 * costs 1.9MB of PDF. A handful of them produced an 11.5MB attachment that SES
 * refused outright ("Message length is more than 10485760 bytes"), which killed
 * the entire notification — every recipient silently got nothing.
 *
 * So we downscale and re-encode server-side, then hand the result to the
 * renderer as an inline `data:` URL. Two useful consequences:
 *
 *   - The browser no longer has to *fetch* these images, which also removes
 *     them from the client-side `PDF_MAX_EMBEDDED_IMAGES` fetch cap (that cap
 *     deliberately exempts `data:` payloads). The budget enforced here replaces
 *     it, bounding what actually matters — document size.
 *   - Render time drops, because network round-trips per photo disappear.
 *
 * Images too small to be worth re-encoding are inlined as they are, byte for
 * byte, so every stored image the optimizer can read reaches the renderer
 * inline and the browser fetches nothing from storage. A signature in
 * particular must never depend on a fetch at render time: the renderer is
 * boxed in (BrowsershotPdfDriver), and a stored file's route answers with a
 * redirect to presigned storage, so a fetched signature is one allowlist
 * entry away from printing as a broken-image icon.
 *
 * The budget is shared out per image rather than spent first-come-first-served,
 * so a submission with many photos yields *smaller* photos rather than a few
 * full-size ones followed by a list of filenames. Dropping an image is the last
 * resort, not the first.
 *
 * Everything here is fail-soft by construction. Any image we cannot read,
 * decode, or re-encode is left exactly as it was — a signed URL the browser
 * fetches like before. The one exception is a signature whose file is gone
 * from storage: no fetch can draw it, so it prints as its file name instead
 * of a broken image, and the loss is reported rather than absorbed.
 */
final class SubmissionPdfImageOptimizer
{
    /**
     * Extensions we will attempt to decode. Anything else (PDF, DOCX, SVG…)
     * is left untouched: the renderer already falls back to a filename chip
     * for files it cannot draw.
     */
    private const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'];

    /**
     * Floors for the adaptive pass. Below these an image stops shrinking and
     * is accepted slightly over its share — a legible photo matters more than
     * hitting the budget exactly, and the attachment guard in
     * `FormEmailNotification` is the real backstop.
     */
    private const MIN_DIMENSION = 480;
    private const MIN_SHARE_BYTES = 60 * 1024;
    private const MAX_SHRINK_ATTEMPTS = 4;

    /**
     * Mirrors `PDF_MAX_EMBEDDED_IMAGES` in `client/lib/forms/pdf/PdfDocumentModel.js`,
     * which the client applies *per answer*. Images we leave as signed URLs
     * still count against it, so beyond this many in one field the renderer
     * would demote the rest to filename chips. Inlining them instead sidesteps
     * the cap entirely — they cost no fetch, which is all that cap bounds.
     */
    private const CLIENT_FETCH_CAP = 12;

    /** What an inlined original may declare itself as; anything else stays a URL. */
    private const INLINE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/x-ms-bmp'];

    /**
     * Rewrite the serialised submission so image answers carry optimised
     * inline payloads instead of signed URLs.
     *
     * @param  array<string,mixed>  $submissionArray  Output of `FormSubmissionResource::toArray()`.
     * @return array<string,mixed>
     */
    public function optimize(Form $form, array $submissionArray): array
    {
        if (! $this->isSupported()) {
            return $submissionArray;
        }

        $data = $submissionArray['data'] ?? null;
        if (! is_array($data)) {
            return $submissionArray;
        }

        $candidates = $this->collectCandidates($form, $data);
        if ($candidates === []) {
            return $submissionArray;
        }

        foreach ($candidates as $candidate) {
            if ($candidate['missing']) {
                $data[$candidate['field']] = $this->withFileUrl($data[$candidate['field']], $candidate['key'], '');
            }
        }
        $candidates = array_values(array_filter($candidates, fn (array $candidate) => ! $candidate['missing']));
        if ($candidates === []) {
            $submissionArray['data'] = $data;

            return $submissionArray;
        }

        // Signatures first: they are what a signed document is for, so the
        // photos share whatever budget they leave, never the other way round.
        $candidates = [
            ...array_values(array_filter($candidates, fn (array $candidate) => $candidate['signature'])),
            ...array_values(array_filter($candidates, fn (array $candidate) => ! $candidate['signature'])),
        ];

        $budget = max(0, (int) config('pdf.image_optimization.total_budget_bytes'));

        // Every image gets an equal share of the document budget, so twenty
        // photos each come out smaller instead of the first five being large
        // and the rest disappearing.
        $share = $budget > 0
            ? max(self::MIN_SHARE_BYTES, intdiv($budget, count($candidates)))
            : PHP_INT_MAX;

        $used = 0;

        // Per field, because the client applies its fetch cap per answer.
        $urlBacked = [];
        $leftAsUrl = 0;
        $dropped = 0;

        foreach ($candidates as $candidate) {
            $fieldId = $candidate['field'];

            // Past the cap this image would be demoted to a filename chip
            // unless it arrives inline, so shrinking it is the only way it
            // renders at all — even if the bytes were fine as they were.
            $mustInline = ($urlBacked[$fieldId] ?? 0) >= self::CLIENT_FETCH_CAP;

            $outcome = $this->processCandidate($form, $candidate, $share, $used, $budget, $mustInline);
            if ($outcome === null) {
                // Left untouched: still a URL the browser has to fetch.
                $urlBacked[$fieldId] = ($urlBacked[$fieldId] ?? 0) + 1;
                $leftAsUrl++;

                continue;
            }

            [$fileUrl, $cost] = $outcome;
            $used += $cost;

            if ($fileUrl === '') {
                $dropped++;
            } elseif (! str_starts_with($fileUrl, 'data:')) {
                $urlBacked[$fieldId] = ($urlBacked[$fieldId] ?? 0) + 1;
                $leftAsUrl++;
            }

            $data[$fieldId] = $this->withFileUrl($data[$fieldId], $candidate['key'], $fileUrl);
        }

        $submissionArray['data'] = $data;

        // Every stored image is meant to arrive inline. One left as a URL has
        // to be fetched by the renderer (and can be refused); one dropped for
        // the budget prints as its file name.
        if ($leftAsUrl > 0 || $dropped > 0) {
            PdfLog::warning('PdfImageOptimizerSkipped', 'Stored images in a PDF were not inlined.', [
                'reason' => $dropped > 0 ? 'budget' : 'left_as_url',
                'left_as_url' => $leftAsUrl,
                'dropped_for_budget' => $dropped,
                'images' => count($candidates),
                'form_id' => $form->id,
                'submission_id' => $submissionArray['id'] ?? null,
            ]);
        }

        return $submissionArray;
    }

    /**
     * The answer with one entry's file_url replaced. Preserves the original
     * container type and keys: the resource builds these with
     * `collect()->filter()->map()`, and filter keeps original keys —
     * re-indexing would change the JSON shape the client renderer receives.
     */
    private function withFileUrl(mixed $value, string|int $key, string $fileUrl): mixed
    {
        $isCollection = $value instanceof Collection;
        $items = $isCollection ? $value->all() : $value;
        $items[$key]['file_url'] = $fileUrl;

        return $isCollection ? new Collection($items) : $items;
    }

    /**
     * Find every stored image referenced by the submission.
     *
     * @param  array<string,mixed>  $data
     * @return list<array{field:string|int, key:string|int, name:string, path:string, size:int, url:string}>
     */
    private function collectCandidates(Form $form, array $data): array
    {
        $candidates = [];

        $signatureFieldIds = collect($form->properties ?? [])
            ->concat($form->removed_properties ?? [])
            ->filter(fn ($property) => ($property['type'] ?? null) === 'signature')
            ->pluck('id')
            ->map(fn ($id) => (string) $id)
            ->all();

        foreach ($data as $fieldId => $value) {
            $items = $value instanceof Collection ? $value->all() : $value;
            if (! is_array($items) || $items === []) {
                continue;
            }

            foreach ($items as $key => $item) {
                if (! is_array($item) || ! isset($item['file_url'], $item['file_name'])) {
                    continue;
                }

                $name = $item['file_name'];
                if (! is_string($name) || $name === '' || ! $this->looksLikeImage($name)) {
                    continue;
                }

                $isSignature = in_array((string) $fieldId, $signatureFieldIds, true);
                try {
                    $path = FileUploadPathService::getFileUploadPath($form->id, $name);
                    if (! Storage::exists($path)) {
                        if ($isSignature) {
                            // No fetch can draw it either: it prints as its
                            // file name, and the loss is seen.
                            report(new PdfBrowserIncident('A signature in a PDF has no stored file; it prints as its file name.', [
                                'form_id' => $form->id,
                                'field_id' => (string) $fieldId,
                            ]));
                            $candidates[] = [
                                'field' => $fieldId, 'key' => $key, 'name' => $name, 'path' => $path, 'size' => 0,
                                'url' => (string) $item['file_url'], 'signature' => true, 'keep_alpha' => false, 'missing' => true,
                            ];
                        }

                        continue;
                    }

                    $size = (int) Storage::size($path);
                    if ($size <= 0) {
                        continue;
                    }
                } catch (Throwable) {
                    // Unreadable or path-rejected: leave the entry alone.
                    continue;
                }

                $candidates[] = [
                    'field' => $fieldId,
                    'key' => $key,
                    'name' => $name,
                    'path' => $path,
                    'size' => $size,
                    'url' => (string) $item['file_url'],
                    'signature' => $isSignature,
                    // A signature is drawn on a transparent sheet, and with a
                    // company stamp under it the transparency is the point:
                    // the page, or the letterhead behind it, shows through
                    // around the ink. A JPEG would put it on a white box.
                    'keep_alpha' => $isSignature && $this->mayCarryAlpha($name),
                    'missing' => false,
                ];
            }
        }

        return $candidates;
    }

    /**
     * @param  array{field:string|int, key:string|int, name:string, path:string, size:int, url:string, signature:bool, keep_alpha:bool}  $candidate
     * @param  bool  $mustInline  Past the client's per-field fetch cap, where staying a URL means not rendering.
     * @return array{0:string, 1:int}|null  `[newFileUrl, bytesCharged]`, or null to leave untouched.
     */
    private function processCandidate(Form $form, array $candidate, int $share, int $used, int $budget, bool $mustInline = false): ?array
    {
        // A signature is never the image dropped to make room: it is shrunk
        // like any other, and charged, but always drawn.
        $droppable = ! $candidate['signature'];

        try {
            // Budget already spent: drop without touching storage. Saves
            // reading and resampling a file whose result cannot be used.
            if ($droppable && $budget > 0 && $used > 0 && $used >= $budget) {
                return ['', 0];
            }

            $skipBelow = (int) config('pdf.image_optimization.skip_below_bytes');

            // Never plan to spend more than the budget still holds. As earlier
            // images overshoot their share, later ones tighten gradually
            // instead of falling off a cliff once the budget runs out.
            $remaining = $budget > 0 ? max(0, $budget - $used) : PHP_INT_MAX;
            $target = min($share, $remaining);

            // Small images keep their original fidelity — re-encoding a crisp
            // logo or screenshot would only degrade it for no real saving.
            // An image that would otherwise not fit is the exception: shrinking
            // it is always better than dropping it, so a submission of many
            // modest photos yields smaller photos rather than missing ones.
            // Past the client's fetch cap the same holds for a different
            // reason — inline is the only form in which it still renders.
            $bytes = null;
            $payload = null;
            if ($mustInline || $candidate['size'] > $skipBelow || $candidate['size'] > $target) {
                $bytes = (string) Storage::get($candidate['path']);
                $payload = $this->shrinkToFit($bytes, $target, $candidate['keep_alpha']);
            }

            // Never let optimisation make a file bigger (common for flat PNGs)
            // — unless inline is the only way this one survives at all.
            if ($payload !== null && ! $mustInline && strlen($payload) >= $candidate['size']) {
                $payload = null;
            }

            $cost = $payload !== null ? strlen($payload) : $candidate['size'];

            // Last resort: even shrunk to its floor the image will not fit, so
            // it is dropped and survives as its filename — the same graceful
            // degradation the renderer already applies beyond its own cap.
            // Never for the first image, so a misconfigured budget cannot
            // produce a gallery with nothing in it.
            if ($droppable && $budget > 0 && $used > 0 && $used + $cost > $budget) {
                return ['', 0];
            }

            if ($payload === null) {
                // Past the pixel limit the browser would have to decode it
                // whole, so it is dropped rather than inlined or fetched.
                $bytes ??= (string) Storage::get($candidate['path']);
                if ($this->exceedsPixelLimit($bytes, @getimagesizefromstring($bytes))) {
                    $context = ['form_id' => $form->id, 'field_id' => (string) $candidate['field']];
                    if ($candidate['signature']) {
                        report(new PdfBrowserIncident('A signature in a PDF exceeds the image pixel limit; it prints as its file name.', $context));
                    } else {
                        PdfLog::warning('PdfImageOptimizerSkipped', 'A stored image in a PDF exceeds the pixel limit; it prints as its file name.', [
                            'reason' => 'too_many_pixels',
                            ...$context,
                        ]);
                    }

                    return ['', 0];
                }

                // Charged against the budget at its own size, and inlined as
                // it is, so the browser fetches nothing; a URL only when the
                // bytes are not an image a browser draws.
                return [$this->inlineOriginal($candidate, $bytes, $skipBelow, $budget) ?? $candidate['url'], $cost];
            }

            $type = $candidate['keep_alpha'] ? 'png' : 'jpeg';

            return ['data:image/' . $type . ';base64,' . base64_encode($payload), $cost];
        } catch (Throwable $e) {
            PdfLog::warning('PdfImageOptimizerSkipped', 'PDF image optimization skipped; the image stays a URL.', [
                'reason' => 'error',
                'form_id' => $form->id,
                'signature' => $candidate['signature'],
                'exception' => class_basename($e),
            ]);

            return null;
        }
    }

    /**
     * The stored bytes as a data: URL, unchanged, or null to leave the URL.
     * Bounded by the larger of the skip threshold and the document budget,
     * which also bounds the JSON POST to the render endpoint.
     *
     * @param  array{path:string, size:int}  $candidate
     */
    private function inlineOriginal(array $candidate, ?string $bytes, int $skipBelow, int $budget): ?string
    {
        if ($candidate['size'] > max($skipBelow, $budget)) {
            return null;
        }
        $bytes ??= (string) Storage::get($candidate['path']);
        $info = $bytes === '' ? false : @getimagesizefromstring($bytes);
        $mime = is_array($info) ? (string) ($info['mime'] ?? '') : '';
        if (! in_array($mime, self::INLINE_MIME_TYPES, true) || (int) $info[0] < 1 || (int) $info[1] < 1
            || $this->exceedsPixelLimit($bytes, $info)) {
            return null;
        }

        return 'data:'.$mime.';base64,'.base64_encode($bytes);
    }

    /**
     * Image bytes from outside storage (an outside host's logo or cover) as a
     * data: URL a page can print: unchanged when small, otherwise downscaled
     * to fit $share. Null when they are not an image a browser draws. An SVG
     * is kept only when small: it is never decoded here.
     */
    public function printableDataUrl(string $bytes, int $share): ?string
    {
        if ($bytes === '') {
            return null;
        }
        $skipBelow = (int) config('pdf.image_optimization.skip_below_bytes');
        if (preg_match('/^\s*(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/is', substr($bytes, 0, 4096)) === 1) {
            return strlen($bytes) <= $skipBelow ? 'data:image/svg+xml;base64,'.base64_encode($bytes) : null;
        }
        $info = @getimagesizefromstring($bytes);
        $mime = is_array($info) ? (string) ($info['mime'] ?? '') : '';
        if (! in_array($mime, self::INLINE_MIME_TYPES, true) || (int) $info[0] < 1 || (int) $info[1] < 1
            || $this->exceedsPixelLimit($bytes, $info)) {
            return null;
        }
        if (strlen($bytes) <= min($skipBelow, max(1, $share)) || ! $this->isSupported()) {
            return strlen($bytes) <= max($skipBelow, $share) ? 'data:'.$mime.';base64,'.base64_encode($bytes) : null;
        }
        $keepAlpha = in_array($mime, ['image/png', 'image/gif', 'image/webp'], true);
        $payload = $this->shrinkToFit($bytes, $share, $keepAlpha);
        if ($payload === null || strlen($payload) >= strlen($bytes)) {
            return strlen($bytes) <= max($skipBelow, $share) ? 'data:'.$mime.';base64,'.base64_encode($bytes) : null;
        }

        return 'data:image/'.($keepAlpha ? 'png' : 'jpeg').';base64,'.base64_encode($payload);
    }

    /**
     * Downscale and re-encode, stepping the dimensions down until the result
     * fits its share of the budget. Returns null when the bytes are not a
     * decodable raster image, so the caller falls back to the original.
     *
     * With `$keepAlpha` the result is a PNG that keeps its transparency.
     */
    private function shrinkToFit(string $bytes, int $share, bool $keepAlpha = false): ?string
    {
        $info = @getimagesizefromstring($bytes);
        if ($info === false) {
            return null;
        }

        [$width, $height] = $info;
        $width = (int) $width;
        $height = (int) $height;

        if ($width < 1 || $height < 1) {
            return null;
        }

        if ($this->exceedsPixelLimit($bytes, $info)) {
            return null;
        }

        $source = @imagecreatefromstring($bytes);
        if ($source === false) {
            return null;
        }

        try {
            // Phone cameras record rotation in EXIF rather than rotating the
            // pixels. The browser honours that tag; GD does not, and our JPEG
            // is written without it — so bake the rotation in first, or every
            // portrait photo would arrive on its side.
            $source = $this->applyOrientation($source, $this->readExifOrientation($bytes));

            $width = imagesx($source);
            $height = imagesy($source);

            $dimension = max(1, (int) config('pdf.image_optimization.max_dimension'));
            $quality = min(100, max(1, (int) config('pdf.image_optimization.quality')));
            $encoded = null;

            for ($attempt = 0; $attempt < self::MAX_SHRINK_ATTEMPTS; $attempt++) {
                $encoded = $this->encodeAt($source, $width, $height, $dimension, $quality, $keepAlpha);
                if ($encoded === null) {
                    return null;
                }

                if (strlen($encoded) <= $share || $dimension <= self::MIN_DIMENSION) {
                    return $encoded;
                }

                $dimension = max(self::MIN_DIMENSION, (int) round($dimension * 0.7));
            }

            return $encoded;
        } finally {
            if ($source instanceof GdImage) {
                imagedestroy($source);
            }
        }
    }

    /** Whether these image bytes are past the pixel limit. */
    public function tooManyPixels(string $bytes): bool
    {
        return $bytes !== '' && $this->exceedsPixelLimit($bytes, @getimagesizefromstring($bytes));
    }

    /**
     * Decoding costs ~4 bytes per pixel regardless of the compressed size, so
     * a small file with enormous dimensions could exhaust the worker here or
     * the browser that draws it. Applies to every path to the document.
     */
    private function exceedsPixelLimit(string $bytes, array|false $info): bool
    {
        $maxPixels = (int) config('pdf.image_optimization.max_source_pixels');
        if ($maxPixels <= 0 || ! is_array($info)) {
            return false;
        }
        [$width, $height] = ($info['mime'] ?? null) === 'image/gif'
            ? $this->gifCanvas($bytes, (int) $info[0], (int) $info[1])
            : [(int) $info[0], (int) $info[1]];

        return $width * $height > $maxPixels;
    }

    /**
     * A GIF's size as a browser decodes it. getimagesize reads only the
     * logical screen, but Chromium grows the canvas to cover any frame that
     * extends past it, so a GIF can declare 1x1 and draw 16384x16384.
     * Anything unreadable counts as past the limit.
     *
     * @return array{int, int}
     */
    private function gifCanvas(string $bytes, int $width, int $height): array
    {
        $unreadable = [PHP_INT_MAX, 1];
        $length = strlen($bytes);
        if ($length < 13) {
            return $unreadable;
        }
        $packed = ord($bytes[10]);
        $at = 13 + (($packed & 0x80) !== 0 ? 3 * (2 << ($packed & 0x07)) : 0);
        while ($at < $length) {
            $block = ord($bytes[$at]);
            if ($block === 0x3B) {
                return [$width, $height];
            }
            if ($block === 0x21) {
                $at = $this->skipGifSubBlocks($bytes, $at + 2);
            } elseif ($block === 0x2C) {
                if ($at + 10 > $length) {
                    return $unreadable;
                }
                $frame = unpack('vleft/vtop/vwidth/vheight/Cpacked', substr($bytes, $at + 1, 9));
                $width = max($width, $frame['left'] + $frame['width']);
                $height = max($height, $frame['top'] + $frame['height']);
                $at += 10;
                if (($frame['packed'] & 0x80) !== 0) {
                    $at += 3 * (2 << ($frame['packed'] & 0x07));
                }
                $at = $this->skipGifSubBlocks($bytes, $at + 1);
            } else {
                return $unreadable;
            }
            if ($at < 0) {
                return $unreadable;
            }
        }

        return [$width, $height];
    }

    /** The offset just past a run of GIF data sub-blocks, or -1 when it is cut short. */
    private function skipGifSubBlocks(string $bytes, int $at): int
    {
        $length = strlen($bytes);
        while ($at < $length) {
            $size = ord($bytes[$at]);
            $at += 1 + $size;
            if ($size === 0) {
                return $at;
            }
        }

        return -1;
    }

    /**
     * Resample to fit `$dimension` on the longest edge and encode as JPEG,
     * or as a PNG that keeps its transparency.
     */
    private function encodeAt(GdImage $source, int $width, int $height, int $dimension, int $quality, bool $keepAlpha = false): ?string
    {
        $longestEdge = max($width, $height);
        $scale = $longestEdge > $dimension ? $dimension / $longestEdge : 1.0;

        $targetWidth = max(1, (int) round($width * $scale));
        $targetHeight = max(1, (int) round($height * $scale));

        $canvas = imagecreatetruecolor($targetWidth, $targetHeight);
        if ($canvas === false) {
            return null;
        }

        try {
            if ($keepAlpha) {
                imagealphablending($canvas, false);
                imagesavealpha($canvas, true);
                $clear = imagecolorallocatealpha($canvas, 0, 0, 0, 127);
                if ($clear !== false) {
                    imagefilledrectangle($canvas, 0, 0, $targetWidth, $targetHeight, $clear);
                }
            } else {
                // JPEG has no alpha channel; without this, transparent regions
                // (signatures, logos) would come out black on a white page.
                $white = imagecolorallocate($canvas, 255, 255, 255);
                if ($white !== false) {
                    imagefilledrectangle($canvas, 0, 0, $targetWidth, $targetHeight, $white);
                }
            }

            imagecopyresampled($canvas, $source, 0, 0, 0, 0, $targetWidth, $targetHeight, $width, $height);

            ob_start();
            $ok = $keepAlpha ? imagepng($canvas, null, 9) : imagejpeg($canvas, null, $quality);
            $output = (string) ob_get_clean();

            return ($ok && $output !== '') ? $output : null;
        } finally {
            imagedestroy($canvas);
        }
    }

    /**
     * Apply an EXIF orientation to a decoded image.
     *
     * Returns the transformed resource, which may be a new one — callers must
     * use the return value (the original is destroyed on replacement).
     */
    private function applyOrientation(GdImage $image, int $orientation): GdImage
    {
        if ($orientation <= 1 || $orientation > 8) {
            return $image;
        }

        // 2/4/5/7 are mirrored variants; 3/6/8 are pure rotations.
        $rotation = match ($orientation) {
            3, 4 => 180,
            5, 6 => -90,
            7, 8 => 90,
            default => 0,
        };

        $result = $image;

        if ($rotation !== 0) {
            $rotated = @imagerotate($result, $rotation, 0);
            if ($rotated !== false) {
                imagedestroy($result);
                $result = $rotated;
            }
        }

        if (in_array($orientation, [2, 4, 5, 7], true)) {
            @imageflip($result, IMG_FLIP_HORIZONTAL);
        }

        return $result;
    }

    /**
     * Read the EXIF orientation tag straight out of the JPEG bytes.
     *
     * Deliberately not using `exif_read_data()`: the `exif` extension is not
     * compiled into the API image, so relying on it would silently produce
     * sideways photos in production while looking correct locally.
     *
     * @return int Orientation 1–8, defaulting to 1 (no transform).
     */
    private function readExifOrientation(string $bytes): int
    {
        $length = strlen($bytes);

        // JPEG SOI marker.
        if ($length < 4 || substr($bytes, 0, 2) !== "\xFF\xD8") {
            return 1;
        }

        $offset = 2;

        // Walk the marker segments looking for APP1 (0xFFE1) carrying "Exif\0\0".
        while ($offset + 4 <= $length) {
            if ($bytes[$offset] !== "\xFF") {
                return 1;
            }

            $marker = ord($bytes[$offset + 1]);

            // Start of scan / end of image — no EXIF ahead of the pixel data.
            if ($marker === 0xDA || $marker === 0xD9) {
                return 1;
            }

            $segmentLength = unpack('n', substr($bytes, $offset + 2, 2))[1] ?? 0;
            if ($segmentLength < 2) {
                return 1;
            }

            if ($marker === 0xE1 && substr($bytes, $offset + 4, 6) === "Exif\x00\x00") {
                return $this->readOrientationFromTiff(
                    substr($bytes, $offset + 10, $segmentLength - 8)
                );
            }

            $offset += 2 + $segmentLength;
        }

        return 1;
    }

    /**
     * Parse the TIFF header + IFD0 of an EXIF payload for tag 0x0112.
     */
    private function readOrientationFromTiff(string $tiff): int
    {
        if (strlen($tiff) < 8) {
            return 1;
        }

        $byteOrder = substr($tiff, 0, 2);
        if ($byteOrder === 'II') {
            $short = 'v';
            $long = 'V';
        } elseif ($byteOrder === 'MM') {
            $short = 'n';
            $long = 'N';
        } else {
            return 1;
        }

        $ifdOffset = unpack($long, substr($tiff, 4, 4))[1] ?? 0;
        if ($ifdOffset < 8 || $ifdOffset + 2 > strlen($tiff)) {
            return 1;
        }

        $entryCount = unpack($short, substr($tiff, $ifdOffset, 2))[1] ?? 0;

        for ($i = 0; $i < $entryCount; $i++) {
            $entryOffset = $ifdOffset + 2 + ($i * 12);
            if ($entryOffset + 12 > strlen($tiff)) {
                return 1;
            }

            $tag = unpack($short, substr($tiff, $entryOffset, 2))[1] ?? 0;
            if ($tag !== 0x0112) {
                continue;
            }

            // Value is a SHORT stored inline in the 4-byte value field.
            $orientation = unpack($short, substr($tiff, $entryOffset + 8, 2))[1] ?? 1;

            return ($orientation >= 1 && $orientation <= 8) ? $orientation : 1;
        }

        return 1;
    }

    private function looksLikeImage(string $fileName): bool
    {
        $extension = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));

        return in_array($extension, self::IMAGE_EXTENSIONS, true);
    }

    /** Formats that can hold transparency, which a JPEG would flatten. */
    private function mayCarryAlpha(string $fileName): bool
    {
        return in_array(strtolower(pathinfo($fileName, PATHINFO_EXTENSION)), ['png', 'gif', 'webp'], true);
    }

    private function isSupported(): bool
    {
        return (bool) config('pdf.image_optimization.enabled')
            && function_exists('imagecreatefromstring')
            && function_exists('imagejpeg');
    }
}
