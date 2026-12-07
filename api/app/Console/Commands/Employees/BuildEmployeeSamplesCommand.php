<?php

namespace App\Console\Commands\Employees;

use App\Service\Employees\Files\PdfHtml;
use App\Service\Employees\Files\SampleSetLoader;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use RuntimeException;

/**
 * Rebuilds the sample-set assets under `resources/employees/samples` from
 * the Blade templates in `resources/views/pdf/employees/samples`, with a local
 * headless Chrome (chrome-headless-shell, Chrome for Testing, Chromium):
 * the sample contract PDF and its page images, the synthetic document images,
 * the name/ID sprite and the signature, plus `manifest.json` (where the
 * contract's blanks and the documents' name and ID boxes are, and each page's
 * text). Run it once after changing a template and commit the result; the
 * sample set itself never needs Chrome.
 */
class BuildEmployeeSamplesCommand extends Command
{
    protected $signature = 'employees:build-samples
        {--chrome= : Path to Chrome, Chromium or chrome-headless-shell}
        {--quality=80 : JPEG quality}';

    protected $description = 'Rebuild the employee onboarding sample-set assets (contract, documents, signature) with a local headless Chrome';

    /** A4 at 96 dpi, and the page-image width the contract and letters are rendered at. */
    private const A4 = ['css' => ['210mm', '297mm'], 'window' => [794, 1123], 'px' => 1240];

    /** Photographed documents: the window and the image width. */
    private const PHOTO = ['css' => ['800px', '540px'], 'window' => [800, 540], 'px' => 1000];

    private const DOCUMENTS = [
        'id_front' => ['file' => 'id-front.jpg', 'frame' => self::PHOTO],
        'id_appendix' => ['file' => 'id-appendix.jpg', 'frame' => self::PHOTO],
        'bank' => ['file' => 'bank.jpg', 'frame' => self::A4],
        'police' => ['file' => 'police.jpg', 'frame' => self::A4],
        'pension' => ['file' => 'pension.jpg', 'frame' => self::A4],
        'form_101' => ['file' => 'form-101.jpg', 'frame' => self::A4],
    ];

    private string $chrome;

    private string $work;

    private int $quality;

    public function handle(): int
    {
        $chrome = $this->findChrome();
        if ($chrome === null) {
            $this->error('No headless Chrome found. Pass --chrome=/path/to/chrome (or set FORMY_PDF_CHROME_PATH).');

            return self::FAILURE;
        }
        if (! function_exists('imagecreatefrompng')) {
            $this->error('The GD extension is required.');

            return self::FAILURE;
        }

        $this->chrome = $chrome;
        $this->quality = max(40, min(95, (int) $this->option('quality')));
        $this->work = storage_path('framework/cache/employee-samples-build');
        File::deleteDirectory($this->work);
        File::ensureDirectoryExists($this->work);
        $out = resource_path(SampleSetLoader::ASSETS);
        File::ensureDirectoryExists($out);

        $this->line('Chrome: ' . $chrome);
        $font = PdfHtml::fontFace();
        if ($font === '') {
            $this->error('The Rubik font is missing from resources/views/pdf/employees/fonts.');

            return self::FAILURE;
        }

        try {
            $manifest = [
                'generated_at' => now()->toIso8601String(),
                'contract' => $this->contract($font, $out),
                'documents' => [],
            ];
            foreach (self::DOCUMENTS as $key => $document) {
                $manifest['documents'][$key] = $this->document($font, $out, $key, $document);
            }
            $manifest['labels'] = $this->labels($font, $out);
            $manifest['signature'] = $this->signature($font, $out);
        } catch (RuntimeException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        } finally {
            File::deleteDirectory($this->work);
        }

        file_put_contents($out . '/manifest.json', json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");

        $total = 0;
        foreach (File::files($out) as $file) {
            $total += $file->getSize();
            $this->line(sprintf('  %-22s %7.1f KB', $file->getFilename(), $file->getSize() / 1024));
        }
        $this->info(sprintf('Wrote %s (%.1f KB in all).', $out, $total / 1024));

        return self::SUCCESS;
    }

    private function contract(string $font, string $out): array
    {
        $view = 'pdf.employees.samples.contract';
        $frame = self::A4;
        $data = ['fontFace' => $font, 'width' => $frame['css'][0], 'height' => $frame['css'][1]];

        $html = $this->html('contract', $view, $data);
        $this->chrome(['--no-pdf-header-footer', '--print-to-pdf=' . $out . '/contract.pdf'], $html);
        if (! is_file($out . '/contract.pdf') || ! str_starts_with((string) file_get_contents($out . '/contract.pdf', length: 5), '%PDF')) {
            throw new RuntimeException('Chrome did not print the sample contract.');
        }

        $measure = $this->measure($html, $frame);
        $pages = [];
        $spots = [];
        $texts = [];
        foreach ($measure['sheets'] as $sheet) {
            $number = (int) $sheet['number'];
            $name = 'contract-' . $number . '.jpg';
            $size = $this->shoot($this->html('contract-' . $number, $view, $data + ['only' => $number]), $frame, $out . '/' . $name);
            $pages[] = ['number' => $number, 'image' => $name, 'width' => $size[0], 'height' => $size[1]];
            $texts[] = self::text($sheet['text'] ?? '');
            foreach ($sheet['spots'] as $spot) {
                $spots[] = ['key' => $spot['key'], 'label' => $spot['label'], 'page' => $number] + self::box($spot);
            }
        }

        return ['file' => 'contract.pdf', 'pages' => $pages, 'spots' => $spots, 'text' => implode("\n\n", $texts)];
    }

    private function document(string $font, string $out, string $key, array $document): array
    {
        $frame = $document['frame'];
        $html = $this->html('doc-' . $key, 'pdf.employees.samples.document', [
            'fontFace' => $font, 'width' => $frame['css'][0], 'height' => $frame['css'][1], 'doc' => $key,
        ]);
        $size = $this->shoot($html, $frame, $out . '/' . $document['file']);
        $sheet = $this->measure($html, $frame)['sheets'][0] ?? ['slots' => [], 'text' => ''];

        return [
            'image' => $document['file'],
            'width' => $size[0],
            'height' => $size[1],
            'slots' => array_map(fn (array $slot) => ['key' => $slot['key']] + self::box($slot), $sheet['slots']),
            'text' => self::text($sheet['text'] ?? ''),
        ];
    }

    private function labels(string $font, string $out): array
    {
        $rows = SampleSetLoader::labelRows();
        $frame = ['css' => ['560px', (count($rows) * 52 + 16) . 'px'], 'window' => [560, count($rows) * 52 + 16], 'px' => 840];
        $html = $this->html('labels', 'pdf.employees.samples.labels', [
            'fontFace' => $font, 'width' => $frame['css'][0], 'height' => $frame['css'][1], 'rows' => $rows, 'transparent' => true,
        ]);
        [$width, $height] = $this->shoot($html, $frame, $out . '/labels.png', transparent: true);
        $sheet = $this->measure($html, $frame)['sheets'][0] ?? ['rows' => []];

        $boxes = [];
        foreach ($sheet['rows'] as $row) {
            $boxes[$row['key']] = [
                round($row['x'] * $width, 1), round($row['y'] * $height, 1),
                round($row['w'] * $width, 1), round($row['h'] * $height, 1),
            ];
        }
        if (count($boxes) !== count($rows)) {
            throw new RuntimeException('The name/ID sprite was not measured.');
        }

        return ['image' => 'labels.png', 'width' => $width, 'height' => $height, 'rows' => $boxes];
    }

    private function signature(string $font, string $out): string
    {
        $frame = ['css' => ['600px', '200px'], 'window' => [600, 200], 'px' => 600];
        $html = $this->html('signature', 'pdf.employees.samples.signature', [
            'fontFace' => $font, 'width' => $frame['css'][0], 'height' => $frame['css'][1], 'transparent' => true,
        ]);
        $this->shoot($html, $frame, $out . '/signature.png', transparent: true);

        return 'signature.png';
    }

    private function html(string $name, string $view, array $data): string
    {
        $path = $this->work . '/' . $name . '.html';
        file_put_contents($path, view($view, $data)->render());

        return $path;
    }

    /**
     * Screenshots the window at the frame's image width and writes it as a
     * JPEG (or a transparent PNG). Returns the image size.
     *
     * @return array{0: int, 1: int}
     */
    private function shoot(string $html, array $frame, string $target, bool $transparent = false): array
    {
        [$width, $height] = $frame['window'];
        $scale = $frame['px'] / $width;
        $png = $this->work . '/' . pathinfo($target, PATHINFO_FILENAME) . '.png';
        @unlink($png);

        $this->chrome(array_values(array_filter([
            '--screenshot=' . $png,
            '--window-size=' . $width . ',' . $height,
            '--force-device-scale-factor=' . round($scale, 5),
            $transparent ? '--default-background-color=00000000' : null,
        ])), $html);

        $image = is_file($png) ? @imagecreatefrompng($png) : false;
        if ($image === false) {
            throw new RuntimeException('Chrome did not take the screenshot for ' . basename($target) . '.');
        }

        // The window may round a pixel past the target width; trim to it.
        $w = min(imagesx($image), (int) $frame['px']);
        $h = min(imagesy($image), (int) round($height * $scale));
        if ($w !== imagesx($image) || $h !== imagesy($image)) {
            $cropped = imagecrop($image, ['x' => 0, 'y' => 0, 'width' => $w, 'height' => $h]);
            $image = $cropped !== false ? $cropped : $image;
        }

        if ($transparent) {
            imagesavealpha($image, true);
            imagepng($image, $target, 9);
        } else {
            imageinterlace($image, false);
            imagejpeg($image, $target, $this->quality);
        }

        return [imagesx($image), imagesy($image)];
    }

    /** Where the page's spots, slots and rows are, and its text: read from the DOM after layout. */
    private function measure(string $html, array $frame): array
    {
        [$width, $height] = $frame['window'];
        $dom = $this->chrome(['--dump-dom', '--window-size=' . $width . ',' . $height], $html);
        if (! preg_match('/data-measure="([^"]*)"/', $dom, $match)) {
            throw new RuntimeException('Chrome did not measure ' . basename($html) . '.');
        }
        $data = json_decode(html_entity_decode($match[1], ENT_QUOTES | ENT_HTML5), true);
        if (! is_array($data) || ! isset($data['sheets'])) {
            throw new RuntimeException('Chrome measured ' . basename($html) . ' unreadably.');
        }

        return $data;
    }

    private function chrome(array $arguments, string $html): string
    {
        $command = array_merge([
            $this->chrome,
            '--headless',
            '--no-sandbox',
            '--disable-gpu',
            '--hide-scrollbars',
            '--no-first-run',
            '--disable-extensions',
            '--allow-file-access-from-files',
            '--virtual-time-budget=5000',
            '--user-data-dir=' . $this->work . '/profile',
        ], $arguments, ['file://' . $html]);

        $result = Process::timeout(120)->run($command);
        if (! $result->successful()) {
            throw new RuntimeException('Chrome failed: ' . trim(mb_substr($result->errorOutput(), 0, 400)));
        }

        return $result->output();
    }

    private function findChrome(): ?string
    {
        $home = rtrim((string) (getenv('HOME') ?: ''), '/');
        $candidates = array_filter([
            $this->option('chrome'),
            config('pdf.browsershot.chrome_path'),
            getenv('CHROME_PATH') ?: null,
        ]);
        foreach ([
            $home . '/.cache/puppeteer/chrome-headless-shell/*/chrome-headless-shell-*/chrome-headless-shell',
            $home . '/.cache/puppeteer/chrome/*/chrome-*/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
            $home . '/.cache/puppeteer/chrome/*/chrome-linux64/chrome',
        ] as $pattern) {
            $found = glob($pattern) ?: [];
            rsort($found);
            array_push($candidates, ...$found);
        }
        array_push(
            $candidates,
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/google-chrome',
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        );

        foreach ($candidates as $candidate) {
            if (is_string($candidate) && $candidate !== '' && is_file($candidate) && is_executable($candidate)) {
                return $candidate;
            }
        }

        return null;
    }

    /** @return array{x: float, y: float, w: float, h: float} fractions of the page, rounded */
    private static function box(array $box): array
    {
        return [
            'x' => round(max(0, min(1, (float) $box['x'])), 4),
            'y' => round(max(0, min(1, (float) $box['y'])), 4),
            'w' => round(max(0, min(1, (float) $box['w'])), 4),
            'h' => round(max(0, min(1, (float) $box['h'])), 4),
        ];
    }

    private static function text(string $text): string
    {
        $text = preg_replace("/[ \t]+/u", ' ', $text) ?? $text;
        $text = preg_replace("/\n{3,}/u", "\n\n", $text) ?? $text;

        return trim($text);
    }
}
