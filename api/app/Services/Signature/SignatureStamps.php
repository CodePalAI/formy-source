<?php

declare(strict_types=1);

namespace App\Services\Signature;

use App\Models\Forms\Form;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\WorkspaceStorageService;
use GdImage;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Throwable;

/**
 * A company stamp under a signature, in one field ("חתימה וחותמת").
 *
 * The signer's browser sends two layers: the stamp, and the signature drawn
 * over it, each with the box it occupied on the sheet the signer saw. Their
 * bytes are never kept as sent. Each layer is decoded and written again here,
 * which drops metadata and anything that is not pixels, and the picture the
 * field stores is drawn from those layers on this side. So the stored image is
 * exactly the stamp under the signature that the evidence describes, whatever
 * the browser claimed its composite looked like.
 *
 * The composite keeps the whole sheet, transparent wherever nothing was
 * drawn, so the document shows the signer's own composition at its own
 * proportions and a letterhead or page background shows through around and
 * under the ink.
 */
final class SignatureStamps
{
    /** Uploading a signature image needs the same plan feature. */
    public const FEATURE = 'file_upload';

    public const MODE_OFF = 'off';

    public const MODE_OPTIONAL = 'optional';

    public const MODE_REQUIRED = 'required';

    public const MODES = [self::MODE_OFF, self::MODE_OPTIONAL, self::MODE_REQUIRED];

    /** How the signer got the stamp. */
    public const SOURCES = ['photo', 'upload', 'maker', 'remembered'];

    /** How the signer gave the signature drawn over it. */
    public const SIGNATURE_SOURCES = ['drawn', 'upload'];

    /** Decoded bytes per layer. A cleaned stamp is a few hundred KB at most. */
    public const MAX_LAYER_BYTES = 2 * 1024 * 1024;

    public const MAX_LAYER_SIDE = 2400;

    public const MIN_LAYER_SIDE = 8;

    /** Decoding costs about four bytes a pixel whatever the file size. */
    public const MAX_LAYER_PIXELS = 4_000_000;

    /** Layers are stored no larger than this on their longest side. */
    public const STORED_LAYER_SIDE = 1600;

    /** The composite's width. At about 10 cm in print this is ~300 DPI. */
    public const COMPOSITE_WIDTH = 1200;

    public const MIN_SPACE = 50;

    public const MAX_SPACE = 4000;

    /** The sheet is wide (5:2 on every device); anything far off is not ours. */
    public const MIN_RATIO = 1.2;

    public const MAX_RATIO = 5.0;

    private const MIME_PATTERN = '#^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=\r\n]+)$#';

    /**
     * The mode the form's author chose for a signature field.
     *
     * @param  array<string,mixed>|null  $field
     */
    public static function fieldMode(?array $field): string
    {
        if (($field['type'] ?? null) !== 'signature') {
            return self::MODE_OFF;
        }

        $mode = $field['signature_stamp'] ?? null;

        return in_array($mode, [self::MODE_OPTIONAL, self::MODE_REQUIRED], true) ? $mode : self::MODE_OFF;
    }

    /**
     * The mode in force for a field on this form: the author's choice while
     * the plan includes it, and an ordinary signature once it does not. A
     * published form whose owner moved to a smaller plan keeps working.
     *
     * @param  array<string,mixed>|null  $field
     */
    public static function modeFor(Form $form, ?array $field): string
    {
        $mode = self::fieldMode($field);

        return $mode !== self::MODE_OFF && self::entitled($form) ? $mode : self::MODE_OFF;
    }

    public static function entitled(Form $form): bool
    {
        return $form->hasFeature(self::FEATURE);
    }

    /**
     * A step's mode, as snapshotted onto a participant when the round began.
     */
    public static function normalizeMode(mixed $mode): string
    {
        return in_array($mode, [self::MODE_OPTIONAL, self::MODE_REQUIRED], true) ? $mode : self::MODE_OFF;
    }

    /**
     * Read and check one stamp entry as the browser sent it.
     *
     * Throws InvalidArgumentException whose message is a reason code:
     * `invalid`, `too_large` or `missing_signature`.
     *
     * @return array{
     *   stamp: string, stamp_type: string, stamp_box: array{x: float, y: float, w: float, h: float},
     *   signature: ?string, signature_type: ?string, signature_box: ?array{x: float, y: float, w: float, h: float},
     *   space: array{w: float, h: float}, source: string, signature_source: string,
     *   received_stamp_sha256: string, received_signature_sha256: ?string
     * }
     */
    public static function parse(mixed $raw, bool $requireSignature = true): array
    {
        if (! is_array($raw)) {
            throw new InvalidArgumentException('invalid');
        }

        $space = self::space($raw['space'] ?? null);
        [$stamp, $stampType] = self::decodeLayer($raw['stamp'] ?? null);
        $stampBox = self::box($raw['stamp_box'] ?? null, $space);

        $signature = null;
        $signatureType = null;
        $signatureBox = null;
        if (($raw['signature'] ?? null) !== null && ($raw['signature'] ?? '') !== '') {
            [$signature, $signatureType] = self::decodeLayer($raw['signature']);
            $signatureBox = self::box($raw['signature_box'] ?? null, $space);
        } elseif ($requireSignature) {
            throw new InvalidArgumentException('missing_signature');
        }

        $source = in_array($raw['source'] ?? null, self::SOURCES, true) ? $raw['source'] : 'upload';
        $signatureSource = in_array($raw['signature_source'] ?? null, self::SIGNATURE_SOURCES, true)
            ? $raw['signature_source']
            : 'drawn';

        return [
            'stamp' => $stamp,
            'stamp_type' => $stampType,
            'stamp_box' => $stampBox,
            'signature' => $signature,
            'signature_type' => $signatureType,
            'signature_box' => $signatureBox,
            'space' => $space,
            'source' => $source,
            'signature_source' => $signatureSource,
            'received_stamp_sha256' => hash('sha256', $stamp),
            'received_signature_sha256' => $signature !== null ? hash('sha256', $signature) : null,
        ];
    }

    /**
     * The bytes a set of entries will add to storage, for the quota check
     * that runs before anything is written.
     */
    public static function incomingBytes(?array $entries): int
    {
        $total = 0;
        foreach ($entries ?? [] as $entry) {
            if (! is_array($entry)) {
                continue;
            }
            foreach (['stamp', 'signature'] as $layer) {
                $value = $entry[$layer] ?? null;
                if (is_string($value) && ($comma = strpos($value, ',')) !== false) {
                    // Each layer is stored once on its own and once inside the composite.
                    $total += 2 * (int) floor((strlen($value) - $comma - 1) * 3 / 4);
                }
            }
        }

        return $total;
    }

    /**
     * Re-encode both layers and draw the composite from them.
     *
     * @param  array<string,mixed>  $entry  the output of {@see parse()}
     * @param  int  $compositeWidth  narrower for a participant, whose composite is kept in the database
     * @return array{stamp: string, signature: ?string, composite: string}
     */
    public static function render(array $entry, int $compositeWidth = self::COMPOSITE_WIDTH): array
    {
        $stamp = self::open($entry['stamp']);
        $signature = $entry['signature'] !== null ? self::open($entry['signature']) : null;
        $canvas = null;

        try {
            $space = $entry['space'];
            $scale = $compositeWidth / $space['w'];
            $width = $compositeWidth;
            $height = max(1, (int) round($space['h'] * $scale));

            $canvas = self::transparentCanvas($width, $height);
            self::place($canvas, $stamp, $entry['stamp_box'], $scale);
            if ($signature !== null && $entry['signature_box'] !== null) {
                self::place($canvas, $signature, $entry['signature_box'], $scale);
            }

            return [
                'stamp' => self::encode(self::fit($stamp, self::STORED_LAYER_SIDE)),
                'signature' => $signature !== null ? self::encode(self::fit($signature, self::STORED_LAYER_SIDE)) : null,
                'composite' => self::encode($canvas),
            ];
        } finally {
            foreach ([$stamp, $signature, $canvas] as $image) {
                if ($image instanceof GdImage) {
                    imagedestroy($image);
                }
            }
        }
    }

    /**
     * Write the rendered layers next to the form's other uploads.
     *
     * Returns the stored names, or null when storage refused a write; any
     * file already written in this call is removed again so nothing is left
     * behind that no record points at.
     *
     * @param  array{stamp: string, signature: ?string, composite: string}  $rendered
     * @return array{stamp: string, signature: ?string, composite: ?string}|null
     */
    public static function store(Form $form, array $rendered, bool $withComposite): ?array
    {
        $plan = [
            'stamp' => ['stamp_', $rendered['stamp']],
            'signature' => $rendered['signature'] !== null ? ['signlayer_', $rendered['signature']] : null,
            'composite' => $withComposite ? ['sign_', $rendered['composite']] : null,
        ];

        $written = [];
        $names = ['stamp' => null, 'signature' => null, 'composite' => null];
        foreach ($plan as $key => $item) {
            if ($item === null) {
                continue;
            }
            [$prefix, $bytes] = $item;
            $name = $prefix . Str::uuid()->toString() . '.png';
            $path = FileUploadPathService::getFileUploadPath($form->id, $name);
            try {
                $ok = Storage::put($path, $bytes);
            } catch (Throwable) {
                $ok = false;
            }
            if (! $ok) {
                Log::error('Failed to store a signature stamp layer', ['form_id' => $form->id, 'layer' => $key]);
                foreach ($written as $writtenPath => $writtenBytes) {
                    try {
                        if (Storage::delete($writtenPath)) {
                            WorkspaceStorageService::remove($form->workspace_id, $writtenBytes);
                        }
                    } catch (Throwable) {
                        // Left for the storage sweep; nothing points at it.
                    }
                }

                return null;
            }
            $written[$path] = strlen($bytes);
            $names[$key] = $name;
            WorkspaceStorageService::add($form->workspace_id, strlen($bytes));
        }

        return $names;
    }

    /**
     * Remove stored layers that no record ended up pointing at.
     *
     * @param  list<string>  $names  as returned by {@see fileNames()}
     */
    public static function delete(Form|int|null $form, array $names): void
    {
        if ($form === null || $names === []) {
            return;
        }
        $form = $form instanceof Form ? $form : Form::find($form);
        if ($form === null) {
            return;
        }

        foreach ($names as $name) {
            if (! is_string($name) || preg_match('/^(stamp|signlayer|sign)_[0-9a-f-]{36}\.png$/', $name) !== 1) {
                continue;
            }
            $path = FileUploadPathService::getFileUploadPath($form->id, $name);
            try {
                $bytes = Storage::exists($path) ? (int) Storage::size($path) : 0;
                if ($bytes > 0 && Storage::delete($path)) {
                    WorkspaceStorageService::remove($form->workspace_id, $bytes);
                }
            } catch (Throwable) {
                // Left for the storage sweep; nothing points at it.
            }
        }
    }

    /**
     * What is kept about a stamp: where it came from, when the server took
     * it, and the hashes that bind the stored files to the evidence.
     *
     * @param  array<string,mixed>  $entry  the output of {@see parse()}
     * @param  array{stamp: string, signature: ?string, composite: string}  $rendered
     * @param  array{stamp: string, signature: ?string, composite: ?string}  $files
     * @return array<string,mixed>
     */
    public static function record(array $entry, array $rendered, array $files, ?string $appliedAt = null): array
    {
        return array_filter([
            'source' => $entry['source'],
            'signature_source' => $entry['signature_source'],
            'applied_at' => $appliedAt ?? now()->toIso8601String(),
            'stamp_sha256' => hash('sha256', $rendered['stamp']),
            'signature_sha256' => $rendered['signature'] !== null ? hash('sha256', $rendered['signature']) : null,
            'composite_sha256' => hash('sha256', $rendered['composite']),
            'received_stamp_sha256' => $entry['received_stamp_sha256'],
            'stamp_box' => $entry['stamp_box'],
            'signature_box' => $entry['signature_box'],
            'space' => $entry['space'],
            'files' => array_filter($files, fn ($name) => $name !== null),
        ], fn ($value) => $value !== null);
    }

    /**
     * The stored file names a record points at.
     *
     * @return list<string>
     */
    public static function fileNames(?array $record): array
    {
        $files = is_array($record['files'] ?? null) ? $record['files'] : [];

        return array_values(array_filter(
            [$files['stamp'] ?? null, $files['signature'] ?? null, $files['composite'] ?? null],
            fn ($name) => is_string($name) && preg_match('/^(stamp|signlayer|sign)_[0-9a-f-]{36}\.png$/', $name) === 1,
        ));
    }

    /**
     * The evidence entry for a stamp: the facts and hashes only, so the sealed
     * record stays small and says nothing the stored files cannot be checked
     * against.
     *
     * @return array<string,mixed>
     */
    public static function evidence(string $fieldId, array $record): array
    {
        return array_filter([
            'field_id' => $fieldId,
            'source' => $record['source'] ?? null,
            'signature_source' => $record['signature_source'] ?? null,
            'applied_at' => $record['applied_at'] ?? null,
            'applied_by' => 'signer',
            'stamp_sha256' => $record['stamp_sha256'] ?? null,
            'signature_sha256' => $record['signature_sha256'] ?? null,
            'composite_sha256' => $record['composite_sha256'] ?? null,
            'files' => is_array($record['files'] ?? null) ? $record['files'] : null,
        ], fn ($value) => $value !== null);
    }

    /**
     * What an owner-side read says about one stamp: how the signer got it and
     * when they applied it. The hashes and file names stay in the evidence.
     *
     * @return array{source: ?string, applied_at: ?string}|null
     */
    public static function summary(mixed $record): ?array
    {
        if (! is_array($record) || ! is_string($record['stamp_sha256'] ?? null)) {
            return null;
        }

        return [
            'source' => in_array($record['source'] ?? null, self::SOURCES, true) ? $record['source'] : null,
            'applied_at' => is_string($record['applied_at'] ?? null) ? $record['applied_at'] : null,
        ];
    }

    /**
     * {@see summary()} for each field of a response's `meta.signature_stamps`.
     *
     * @return array<string, array{source: ?string, applied_at: ?string}>
     */
    public static function summaries(mixed $records): array
    {
        $summaries = [];
        foreach (is_array($records) ? $records : [] as $fieldId => $record) {
            if (($summary = self::summary($record)) !== null) {
                $summaries[(string) $fieldId] = $summary;
            }
        }

        return $summaries;
    }

    /**
     * The stamps a signature-record page prints: the field, a small copy of
     * the stamp as stored, how and when the signer applied it, and the hash
     * the evidence sealed.
     *
     * @param  list<mixed>|null  $stamps  `signature_evidence.stamps`
     * @return list<array<string,mixed>>|null
     */
    public static function certificateEntries(Form $form, mixed $stamps): ?array
    {
        if (! is_array($stamps) || $stamps === []) {
            return null;
        }
        $names = collect($form->properties ?? [])
            ->concat($form->removed_properties ?? [])
            ->filter(fn ($field) => is_array($field) && isset($field['id']))
            ->mapWithKeys(fn ($field) => [(string) $field['id'] => (string) ($field['name'] ?? '')])
            ->all();

        $entries = [];
        foreach (array_slice(array_values($stamps), 0, 20) as $stamp) {
            if (! is_array($stamp) || ! is_string($stamp['stamp_sha256'] ?? null)) {
                continue;
            }
            $fieldId = (string) ($stamp['field_id'] ?? '');
            $entries[] = [
                'field_id' => $fieldId,
                'field_name' => $names[$fieldId] ?? null,
                'source' => in_array($stamp['source'] ?? null, self::SOURCES, true) ? $stamp['source'] : null,
                'applied_at' => is_string($stamp['applied_at'] ?? null) ? $stamp['applied_at'] : null,
                'applied_by' => 'signer',
                'stamp_sha256' => $stamp['stamp_sha256'],
                'image' => self::thumbnailDataUrl($form, $stamp['files']['stamp'] ?? null),
            ];
        }

        return $entries === [] ? null : $entries;
    }

    /**
     * Put each stored stamp's hash on the signer's journey.
     *
     * The browser reports when the signer applied a stamp; only the server
     * knows the hash of the stamp it stored. The last report for each field
     * gets that hash, so the hash-chained trail names the exact image, and a
     * field with no report gets one, just before the response was confirmed.
     *
     * @param  array<int,mixed>|null  $events  the trail as the browser sent it
     * @param  array<string,array<string,mixed>>  $records  field id => record from {@see record()}
     * @return array<int,mixed>|null
     */
    public static function annotateAuditEvents(?array $events, array $records): ?array
    {
        if ($records === [] || ! is_array($events)) {
            return $events;
        }
        $events = array_values($events);

        foreach ($records as $fieldId => $record) {
            if (! is_array($record) || ! is_string($record['stamp_sha256'] ?? null)) {
                continue;
            }
            $facts = [
                'field_id' => (string) $fieldId,
                'source' => $record['source'] ?? null,
                'applied_by' => 'signer',
                'stamp_sha256' => $record['stamp_sha256'],
            ];

            $found = null;
            foreach ($events as $index => $event) {
                if (is_array($event) && ($event['type'] ?? null) === 'stamp_applied'
                    && (string) ($event['meta']['field_id'] ?? '') === (string) $fieldId) {
                    $found = $index;
                }
            }

            if ($found !== null) {
                $meta = is_array($events[$found]['meta'] ?? null) ? $events[$found]['meta'] : [];
                $events[$found]['meta'] = array_filter(array_merge($meta, $facts), fn ($value) => $value !== null);

                continue;
            }

            $confirmed = null;
            foreach ($events as $index => $event) {
                if (is_array($event) && ($event['type'] ?? null) === 'submission_confirmed') {
                    $confirmed = $index;
                }
            }
            $added = ['type' => 'stamp_applied', 'at' => null, 'meta' => array_filter($facts, fn ($value) => $value !== null)];
            if ($confirmed === null) {
                $events[] = $added;
            } else {
                array_splice($events, $confirmed, 0, [$added]);
            }
        }

        return $events;
    }

    /**
     * Compare stored files with the hashes the evidence sealed.
     *
     * 'verified' when every file still matches, 'failed' when one differs,
     * 'unavailable' when a file cannot be read at all.
     *
     * @param  list<array<string,mixed>>  $stamps
     */
    public static function verifyFiles(Form|int $form, array $stamps): string
    {
        $formId = $form instanceof Form ? $form->id : $form;
        $unavailable = false;

        foreach ($stamps as $stamp) {
            if (! is_array($stamp)) {
                return 'failed';
            }
            $files = is_array($stamp['files'] ?? null) ? $stamp['files'] : [];
            foreach (['stamp' => 'stamp_sha256', 'signature' => 'signature_sha256', 'composite' => 'composite_sha256'] as $key => $hashKey) {
                $expected = $stamp[$hashKey] ?? null;
                $name = $files[$key] ?? null;
                if (! is_string($expected) || $expected === '') {
                    continue;
                }
                if (! is_string($name) || $name === '' || str_contains($name, '/') || str_contains($name, '\\')) {
                    $unavailable = true;

                    continue;
                }
                try {
                    $path = FileUploadPathService::getFileUploadPath($formId, $name);
                    $bytes = Storage::exists($path) ? Storage::get($path) : null;
                } catch (Throwable) {
                    $bytes = null;
                }
                if (! is_string($bytes)) {
                    $unavailable = true;

                    continue;
                }
                if (! hash_equals($expected, hash('sha256', $bytes))) {
                    return 'failed';
                }
            }
        }

        return $unavailable ? 'unavailable' : 'verified';
    }

    /**
     * A small copy of a stored stamp layer for the signature-record page.
     */
    public static function thumbnailDataUrl(Form|int $form, ?string $fileName, int $side = 360): ?string
    {
        if (! is_string($fileName) || preg_match('/^stamp_[0-9a-f-]{36}\.png$/', $fileName) !== 1) {
            return null;
        }

        try {
            $path = FileUploadPathService::getFileUploadPath($form instanceof Form ? $form->id : $form, $fileName);
            if (! Storage::exists($path)) {
                return null;
            }
            $image = self::open((string) Storage::get($path));
        } catch (Throwable) {
            return null;
        }

        try {
            $fitted = self::fit($image, $side);
            $image = $fitted;

            return 'data:image/png;base64,' . base64_encode(self::encode($fitted));
        } catch (Throwable) {
            return null;
        } finally {
            if ($image instanceof GdImage) {
                imagedestroy($image);
            }
        }
    }

    /**
     * @return array{w: float, h: float}
     */
    private static function space(mixed $raw): array
    {
        $w = self::number($raw['w'] ?? null);
        $h = self::number($raw['h'] ?? null);
        if ($w === null || $h === null
            || $w < self::MIN_SPACE || $h < self::MIN_SPACE
            || $w > self::MAX_SPACE || $h > self::MAX_SPACE) {
            throw new InvalidArgumentException('invalid');
        }
        $ratio = $w / $h;
        if ($ratio < self::MIN_RATIO || $ratio > self::MAX_RATIO) {
            throw new InvalidArgumentException('invalid');
        }

        return ['w' => $w, 'h' => $h];
    }

    /**
     * A box on the sheet. It may reach a little past the edges (a stamp
     * dragged to the side, a signature's tail), never somewhere else entirely.
     *
     * @param  array{w: float, h: float}  $space
     * @return array{x: float, y: float, w: float, h: float}
     */
    private static function box(mixed $raw, array $space): array
    {
        $x = self::number($raw['x'] ?? null);
        $y = self::number($raw['y'] ?? null);
        $w = self::number($raw['w'] ?? null);
        $h = self::number($raw['h'] ?? null);
        if ($x === null || $y === null || $w === null || $h === null || $w < 1 || $h < 1) {
            throw new InvalidArgumentException('invalid');
        }
        if ($w > $space['w'] * 3 || $h > $space['h'] * 3
            || $x + $w < 0 || $y + $h < 0
            || $x > $space['w'] || $y > $space['h']) {
            throw new InvalidArgumentException('invalid');
        }

        return [
            'x' => round($x, 2),
            'y' => round($y, 2),
            'w' => round($w, 2),
            'h' => round($h, 2),
        ];
    }

    private static function number(mixed $value): ?float
    {
        if (! is_int($value) && ! is_float($value) && ! (is_string($value) && is_numeric($value))) {
            return null;
        }
        $number = (float) $value;

        return is_finite($number) ? $number : null;
    }

    /**
     * @return array{0: string, 1: string} decoded bytes and their type
     */
    private static function decodeLayer(mixed $value): array
    {
        if (! is_string($value) || preg_match(self::MIME_PATTERN, $value, $matches) !== 1) {
            throw new InvalidArgumentException('invalid');
        }
        // Checked before decoding so an oversized payload is not expanded first.
        if ((int) floor(strlen($matches[2]) * 3 / 4) > self::MAX_LAYER_BYTES + 4) {
            throw new InvalidArgumentException('too_large');
        }
        $bytes = base64_decode($matches[2], true);
        if (! is_string($bytes) || $bytes === '') {
            throw new InvalidArgumentException('invalid');
        }
        if (strlen($bytes) > self::MAX_LAYER_BYTES) {
            throw new InvalidArgumentException('too_large');
        }

        $type = $matches[1];
        $magic = match ($type) {
            'png' => str_starts_with($bytes, "\x89PNG\r\n\x1a\n"),
            'jpeg' => str_starts_with($bytes, "\xFF\xD8\xFF"),
            'webp' => strlen($bytes) > 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP',
        };
        if (! $magic) {
            throw new InvalidArgumentException('invalid');
        }

        $info = @getimagesizefromstring($bytes);
        if ($info === false) {
            throw new InvalidArgumentException('invalid');
        }
        [$width, $height] = [(int) $info[0], (int) $info[1]];
        if ($width < self::MIN_LAYER_SIDE || $height < self::MIN_LAYER_SIDE) {
            throw new InvalidArgumentException('invalid');
        }
        if ($width > self::MAX_LAYER_SIDE || $height > self::MAX_LAYER_SIDE
            || $width * $height > self::MAX_LAYER_PIXELS) {
            throw new InvalidArgumentException('too_large');
        }

        // Only an image that really decodes is accepted, so storing it cannot
        // fail later on a queue, after the signer was told it arrived.
        $image = self::open($bytes);
        imagedestroy($image);

        return [$bytes, $type];
    }

    private static function open(string $bytes): GdImage
    {
        if (! function_exists('imagecreatefromstring')) {
            throw new InvalidArgumentException('invalid');
        }
        $image = @imagecreatefromstring($bytes);
        if (! $image instanceof GdImage) {
            throw new InvalidArgumentException('invalid');
        }
        if (! imageistruecolor($image)) {
            imagepalettetotruecolor($image);
        }
        imagealphablending($image, false);
        imagesavealpha($image, true);

        return $image;
    }

    private static function transparentCanvas(int $width, int $height): GdImage
    {
        $canvas = imagecreatetruecolor($width, $height);
        if (! $canvas instanceof GdImage) {
            throw new InvalidArgumentException('invalid');
        }
        imagealphablending($canvas, false);
        imagesavealpha($canvas, true);
        // Transparent white, so a viewer that ignores alpha shows paper rather than black.
        $clear = imagecolorallocatealpha($canvas, 255, 255, 255, 127);
        imagefilledrectangle($canvas, 0, 0, $width - 1, $height - 1, $clear);
        imagealphablending($canvas, true);

        return $canvas;
    }

    /**
     * @param  array{x: float, y: float, w: float, h: float}  $box
     */
    private static function place(GdImage $canvas, GdImage $layer, array $box, float $scale): void
    {
        $width = max(1, (int) round($box['w'] * $scale));
        $height = max(1, (int) round($box['h'] * $scale));
        // Resampled on its own transparent canvas first: resampling straight
        // onto the sheet would blend the layer's edge pixels with the sheet's
        // transparent white and leave a pale fringe around the ink.
        $scaled = imagecreatetruecolor($width, $height);
        imagealphablending($scaled, false);
        imagesavealpha($scaled, true);
        $clear = imagecolorallocatealpha($scaled, 255, 255, 255, 127);
        imagefilledrectangle($scaled, 0, 0, $width - 1, $height - 1, $clear);
        imagecopyresampled($scaled, $layer, 0, 0, 0, 0, $width, $height, imagesx($layer), imagesy($layer));
        imagealphablending($canvas, true);
        imagecopy($canvas, $scaled, (int) round($box['x'] * $scale), (int) round($box['y'] * $scale), 0, 0, $width, $height);
        imagedestroy($scaled);
    }

    /**
     * The same image, no larger than `$side` on its longest edge. Returns the
     * original when it already fits; otherwise the original is released.
     */
    private static function fit(GdImage $image, int $side): GdImage
    {
        $width = imagesx($image);
        $height = imagesy($image);
        $longest = max($width, $height);
        if ($longest <= $side) {
            return $image;
        }
        $scale = $side / $longest;
        $targetWidth = max(1, (int) round($width * $scale));
        $targetHeight = max(1, (int) round($height * $scale));
        $resized = imagecreatetruecolor($targetWidth, $targetHeight);
        imagealphablending($resized, false);
        imagesavealpha($resized, true);
        $clear = imagecolorallocatealpha($resized, 255, 255, 255, 127);
        imagefilledrectangle($resized, 0, 0, $targetWidth - 1, $targetHeight - 1, $clear);
        imagecopyresampled($resized, $image, 0, 0, 0, 0, $targetWidth, $targetHeight, $width, $height);

        return $resized;
    }

    private static function encode(GdImage $image): string
    {
        imagesavealpha($image, true);
        ob_start();
        $ok = imagepng($image, null, 9);
        $bytes = (string) ob_get_clean();
        if (! $ok || $bytes === '') {
            throw new InvalidArgumentException('invalid');
        }

        return $bytes;
    }
}
