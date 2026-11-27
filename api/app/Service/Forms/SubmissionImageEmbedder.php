<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mime\Email;

/**
 * Embeds uploaded images directly into a submission notification, so a photo or
 * a signature is visible in the message rather than behind a link the recipient
 * has to click, authenticate for, and download.
 *
 * For Formy the signature field is the case that matters most: it is the
 * product's metered feature, and a notification that says "signature: [link]"
 * makes the owner do work to see the one thing they were waiting for.
 *
 * Three constraints shape the implementation:
 *
 * - **The message has one byte budget, not two.** Mail transports reject an
 *   oversized message outright, and a rejected message means the recipient gets
 *   *nothing* — worse than an email with no pictures in it. The PDF attachment
 *   already spends from `pdf.email_attachment_max_bytes`; images spend from what
 *   is left, and the PDF is served first because it is the fiscal artifact.
 * - **The file type is decided by content, not by name.** A respondent controls
 *   the filename, so `.png` proves nothing.
 * - **Failure is never fatal.** Any problem reading or embedding a file drops
 *   that image and leaves the existing link in place.
 */
class SubmissionImageEmbedder
{
    /**
     * MIME types that every mail client renders from a CID part.
     *
     * SVG is deliberately absent. It is a document format that can carry script
     * and external references, mail clients disagree wildly on how much of it
     * they execute, and nothing a respondent uploads from a phone is an SVG.
     */
    private const EMBEDDABLE_MIME_TYPES = [
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/webp',
    ];

    /**
     * Ceiling for a single image, so one large photo cannot consume the whole
     * budget and starve every other attachment on the message.
     */
    private const MAX_SINGLE_IMAGE_BYTES = 2 * 1024 * 1024;

    /**
     * Widest an image may be rendered, in CSS pixels.
     *
     * The mail layout's content cell is 570px with 32px of padding on each
     * side. This is emitted as an HTML `width` attribute rather than left to
     * `max-width`, because Outlook on Windows renders through Word and ignores
     * `max-width` entirely — a 4000px phone photo would otherwise stretch the
     * message far past the viewport and push every line of text off-screen.
     */
    private const MAX_DISPLAY_WIDTH = 506;

    /**
     * Tallest an image may be rendered, in CSS pixels.
     *
     * Must stay in step with the `max-height` in the notification's Blade
     * template: this is the value the emitted `width` attribute is derived
     * from so that Outlook, which supports neither `max-width` nor
     * `max-height`, still lands on the same box every other client computes.
     */
    private const MAX_DISPLAY_HEIGHT = 420;

    /**
     * Upper bound on how many images one notification will inline. Past a
     * handful the email stops being readable and starts being a gallery, and
     * every additional part costs the recipient download time on mobile data.
     */
    private const MAX_IMAGES = 10;

    /**
     * Invalid and missing filenames count too. Without an attempt ceiling, a
     * hostile submission can make the mail worker issue unbounded storage reads
     * while never adding a single image to `$prepared`.
     */
    private const MAX_CANDIDATES = 20;

    /**
     * A small compressed PNG can expand into hundreds of megapixels when the
     * recipient's client decodes it. Inlining makes that decode automatic, so
     * raw-byte limits alone are not enough.
     */
    private const MAX_IMAGE_PIXELS = 20_000_000;

    private const MAX_TOTAL_IMAGE_PIXELS = 40_000_000;

    /** @var array<string, array{cid: string, bytes: string, mime: string, width: int}> */
    private array $prepared = [];

    /** @var array<string, true> */
    private array $attempted = [];

    private int $bytesUsed = 0;

    private int $pixelsUsed = 0;

    /**
     * Selects which of a submission's uploaded files can be inlined.
     *
     * Nothing is attached here — this only reads and measures, so the caller can
     * decide the budget before the message is built.
     *
     * @param  array  $fields  Output of FormSubmissionFormatter::getFieldsWithValue()
     * @param  int  $budgetBytes  Raw bytes still available on this message
     * @return array<string, string> filename => content id, for the view
     */
    public function prepare(Form $form, array $fields, int $budgetBytes): array
    {
        $this->prepared = [];
        $this->attempted = [];
        $this->bytesUsed = 0;
        $this->pixelsUsed = 0;

        if ($budgetBytes <= 0) {
            return [];
        }

        foreach ($fields as $field) {
            foreach ($field['email_data'] ?? [] as $file) {
                $fileName = $file['file_name'] ?? null;

                if (!is_string($fileName) || $fileName === '') {
                    continue;
                }

                if (isset($this->attempted[$fileName])) {
                    // The same upload can appear in more than one field; embed
                    // or reject it once and let every reference share the result.
                    continue;
                }

                if (count($this->attempted) >= self::MAX_CANDIDATES) {
                    return $this->contentIds();
                }

                $this->attempted[$fileName] = true;

                if (count($this->prepared) >= self::MAX_IMAGES) {
                    return $this->contentIds();
                }

                $this->prepareOne($form, $fileName, $budgetBytes);
            }
        }

        return $this->contentIds();
    }

    /**
     * Raw bytes claimed by the prepared images, so the caller can keep its own
     * accounting of what the message now weighs.
     */
    public function bytesUsed(): int
    {
        return $this->bytesUsed;
    }

    /**
     * Attaches the prepared parts to the outgoing message.
     *
     * Split from `prepare()` because Symfony's Email is only reachable inside a
     * `withSymfonyMessage()` callback, which runs later than the point where the
     * view data has to be decided.
     */
    public function attachTo(Email $email): void
    {
        foreach ($this->prepared as $part) {
            $email->embed($part['bytes'], $part['cid'], $part['mime']);
        }
    }

    /**
     * Rendered width per filename, for the view's `width` attribute.
     *
     * @return array<string, int>
     */
    public function displayWidths(): array
    {
        return array_map(static fn (array $part): int => $part['width'], $this->prepared);
    }

    private function prepareOne(Form $form, string $fileName, int $budgetBytes): void
    {
        try {
            // Routed through the same path builder the download endpoint uses,
            // which rejects traversal components — the filename originates in a
            // submission payload and is not trustworthy on its own.
            $path = FileUploadPathService::getFileUploadPath($form->id, $fileName);

            if (!Storage::exists($path)) {
                return;
            }

            $size = Storage::size($path);

            // Checked before reading: the point of a budget is to avoid pulling
            // an oversized file into memory, not to discover afterwards that we
            // should not have.
            if ($size <= 0 || $size > self::MAX_SINGLE_IMAGE_BYTES) {
                return;
            }

            if ($this->bytesUsed + $size > $budgetBytes) {
                return;
            }

            $bytes = Storage::get($path);

            if ($bytes === null || $bytes === '') {
                return;
            }

            $mime = $this->sniffMimeType($bytes);

            if ($mime === null) {
                return;
            }

            $dimensions = $this->safeDimensions($bytes, $mime);
            if ($dimensions === null) {
                return;
            }

            [$width, $height, $pixels] = $dimensions;

            if ($this->pixelsUsed + $pixels > self::MAX_TOTAL_IMAGE_PIXELS) {
                return;
            }

            $this->prepared[$fileName] = [
                'cid' => $this->contentId($fileName),
                'bytes' => $bytes,
                'mime' => $mime,
                'width' => $this->displayWidth($width, $height),
            ];

            $this->bytesUsed += strlen($bytes);
            $this->pixelsUsed += $pixels;
        } catch (\Throwable $exception) {
            // An unreadable file costs this one image and nothing else.
            Log::warning('Formy mail: could not inline an uploaded image', [
                'form_id' => $form->id ?? null,
                'error' => $exception->getMessage(),
            ]);
        }
    }

    /**
     * Reads the type out of the bytes themselves.
     *
     * The extension is respondent-controlled, so it is evidence of intent at
     * best. Returns null for anything not on the embeddable list, which is what
     * keeps a PDF or an SVG from being handed to the client as an `<img>`.
     */
    private function sniffMimeType(string $bytes): ?string
    {
        $finfo = finfo_open(FILEINFO_MIME_TYPE);

        if ($finfo === false) {
            return null;
        }

        $mime = finfo_buffer($finfo, $bytes);
        finfo_close($finfo);

        if (!is_string($mime)) {
            return null;
        }

        $mime = strtolower($mime);

        return in_array($mime, self::EMBEDDABLE_MIME_TYPES, true) ? $mime : null;
    }

    /**
     * Rendered width for an image, never upscaling it.
     *
     * A signature capture is often only ~300px wide; blowing it up to the full
     * content width would render it blurry. Small images keep their own size,
     * large ones are capped.
     */
    private function safeDimensions(string $bytes, string $mime): ?array
    {
        $dimensions = @getimagesizefromstring($bytes);

        if (!is_array($dimensions)) {
            return null;
        }

        $width = $dimensions[0] ?? null;
        $height = $dimensions[1] ?? null;

        if (!is_int($width) || !is_int($height) || $width <= 0 || $height <= 0) {
            return null;
        }

        // Division avoids overflowing while checking a hostile dimension pair.
        if ($width > self::MAX_IMAGE_PIXELS || $height > intdiv(self::MAX_IMAGE_PIXELS, $width)) {
            return null;
        }

        if (!$this->hasCompleteContainer($bytes, $mime)) {
            return null;
        }

        // A concrete width attribute is Outlook's only reliable sizing control.
        // If proportional scaling to the height cap rounds below one pixel,
        // there is no truthful attribute to emit; leave the extreme-ratio image
        // behind its download link rather than letting Outlook draw it full-size.
        if (intdiv($width * self::MAX_DISPLAY_HEIGHT, $height) < 1) {
            return null;
        }

        return [$width, $height, $width * $height];
    }

    /**
     * Cheaply rejects truncated containers without decoding their full pixel
     * buffers in the queue worker. The dimension guard above is what contains
     * decompression cost; these checks prevent obviously broken previews.
     */
    private function hasCompleteContainer(string $bytes, string $mime): bool
    {
        return match ($mime) {
            'image/png' => $this->hasStaticPngContainer($bytes),
            'image/jpeg' => str_starts_with($bytes, "\xff\xd8")
                && str_ends_with($bytes, "\xff\xd9"),
            'image/gif' => $this->hasSingleGifFrame($bytes),
            'image/webp' => $this->hasStaticWebpContainer($bytes),
            default => false,
        };
    }

    /**
     * Walk the PNG chunks to reject truncation, trailing bytes and APNG.
     */
    private function hasStaticPngContainer(string $bytes): bool
    {
        $length = strlen($bytes);
        if ($length < 45 || !str_starts_with($bytes, "\x89PNG\r\n\x1a\n")) {
            return false;
        }

        $offset = 8;
        $firstChunk = true;
        $hasImageData = false;

        while ($offset + 12 <= $length) {
            $chunkLength = unpack('Nlength', substr($bytes, $offset, 4))['length'];
            $chunkType = substr($bytes, $offset + 4, 4);
            $dataEnd = $offset + 8 + $chunkLength;

            if ($dataEnd + 4 > $length) {
                return false;
            }

            if ($firstChunk && ($chunkType !== 'IHDR' || $chunkLength !== 13)) {
                return false;
            }

            if (!$firstChunk && $chunkType === 'IHDR') {
                return false;
            }

            if (in_array($chunkType, ['acTL', 'fcTL', 'fdAT'], true)) {
                return false;
            }

            if ($chunkType === 'IDAT') {
                $hasImageData = true;
            }

            $offset = $dataEnd + 4;
            $firstChunk = false;

            if ($chunkType === 'IEND') {
                return $chunkLength === 0 && $hasImageData && $offset === $length;
            }
        }

        return false;
    }

    /**
     * Validates the GIF block stream and accepts exactly one image descriptor.
     * An animation can decompress the same canvas hundreds of times while still
     * fitting both the byte and per-frame pixel limits, so animated uploads stay
     * behind their download link instead of decoding automatically in the inbox.
     */
    private function hasSingleGifFrame(string $bytes): bool
    {
        if (strlen($bytes) < 14
            || (! str_starts_with($bytes, 'GIF87a') && ! str_starts_with($bytes, 'GIF89a'))) {
            return false;
        }

        $offset = 13;
        $logicalScreenPacked = ord($bytes[10]);
        if (($logicalScreenPacked & 0x80) !== 0) {
            $offset += 3 * (2 ** (($logicalScreenPacked & 0x07) + 1));
        }

        $frames = 0;
        $length = strlen($bytes);

        while ($offset < $length) {
            $marker = ord($bytes[$offset++]);

            if ($marker === 0x3b) {
                return $frames === 1 && $offset === $length;
            }

            if ($marker === 0x00) {
                continue;
            }

            if ($marker === 0x21) {
                if ($offset >= $length) {
                    return false;
                }

                $offset++; // Extension label.
                if (! $this->skipGifSubBlocks($bytes, $offset)) {
                    return false;
                }
                continue;
            }

            if ($marker !== 0x2c || $offset + 9 > $length) {
                return false;
            }

            $frames++;
            if ($frames > 1) {
                return false;
            }

            $imagePacked = ord($bytes[$offset + 8]);
            $offset += 9;
            if (($imagePacked & 0x80) !== 0) {
                $offset += 3 * (2 ** (($imagePacked & 0x07) + 1));
            }

            if ($offset >= $length) {
                return false;
            }

            $offset++; // LZW minimum code size.
            if (! $this->skipGifSubBlocks($bytes, $offset)) {
                return false;
            }
        }

        return false;
    }

    private function skipGifSubBlocks(string $bytes, int &$offset): bool
    {
        $length = strlen($bytes);

        while ($offset < $length) {
            $blockLength = ord($bytes[$offset++]);
            if ($blockLength === 0) {
                return true;
            }

            if ($offset + $blockLength > $length) {
                return false;
            }

            $offset += $blockLength;
        }

        return false;
    }

    /**
     * Walks the RIFF chunk table so trailing polyglot bytes and animated WebP
     * containers cannot pass a prefix-only signature check.
     */
    private function hasStaticWebpContainer(string $bytes): bool
    {
        $length = strlen($bytes);
        if ($length < 20
            || substr($bytes, 0, 4) !== 'RIFF'
            || substr($bytes, 8, 4) !== 'WEBP'
            || unpack('Vlength', substr($bytes, 4, 4))['length'] + 8 !== $length) {
            return false;
        }

        $offset = 12;
        $hasImageData = false;

        while ($offset + 8 <= $length) {
            $chunkType = substr($bytes, $offset, 4);
            $chunkLength = unpack('Vlength', substr($bytes, $offset + 4, 4))['length'];
            $offset += 8;

            if ($offset + $chunkLength > $length) {
                return false;
            }

            if ($chunkType === 'ANIM' || $chunkType === 'ANMF') {
                return false;
            }

            if ($chunkType === 'VP8X' && $chunkLength > 0 && (ord($bytes[$offset]) & 0x02) !== 0) {
                return false;
            }

            if (in_array($chunkType, ['VP8 ', 'VP8L'], true)) {
                $hasImageData = true;
            }

            $offset += $chunkLength + ($chunkLength % 2);
        }

        return $hasImageData && $offset === $length;
    }

    /**
     * Rendered width for known-safe dimensions, never upscaling the image.
     */
    private function displayWidth(int $width, int $height): int
    {
        $limit = min($width, self::MAX_DISPLAY_WIDTH);

        // Outlook on Windows honours neither `max-width` nor `max-height`, so
        // the width attribute is the only cap it obeys — and it scales height
        // proportionally from it. A 1080x3000 phone screenshot capped on width
        // alone would still render 1406px tall there. Narrowing the image until
        // its proportional height fits makes the one attribute enforce both
        // bounds, and lands on exactly the box a client that *does* support the
        // CSS would compute, so the two rendering paths agree.
        $widthAtMaxHeight = (int) floor($width * self::MAX_DISPLAY_HEIGHT / $height);
        $limit = min($limit, $widthAtMaxHeight);

        return $limit;
    }

    /**
     * A stable, opaque content id.
     *
     * Derived from a hash rather than the filename: the original may contain
     * Hebrew, spaces or quotes, none of which belong unescaped in a `cid:` URL
     * or a MIME header.
     */
    private function contentId(string $fileName): string
    {
        return 'formy-' . substr(hash('sha256', $fileName), 0, 32);
    }

    /** @return array<string, string> */
    private function contentIds(): array
    {
        return array_map(static fn (array $part): string => $part['cid'], $this->prepared);
    }
}
