<?php

declare(strict_types=1);

use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SharesBrowserSession;
use App\Services\Pdf\SubmissionPdfRenderer;

it('hands a batch to a driver that can share one browser', function () {
    $driver = new class () implements PdfDriver, SharesBrowserSession {
        public int $batches = 0;

        public array $context = [];

        public function htmlToPdf(string $html): string
        {
            return '%PDF';
        }

        public function producesRealPdfs(): bool
        {
            return true;
        }

        public function withSharedBrowser(callable $work, array $context = []): mixed
        {
            $this->batches++;
            $this->context = $context;

            return $work();
        }
    };
    app()->instance(PdfDriver::class, $driver);

    expect(app(SubmissionPdfRenderer::class)->withSharedBrowser(fn () => 'done', ['form_id' => 5, 'pass' => 1]))->toBe('done')
        ->and($driver->batches)->toBe(1)
        // What identifies the batch reaches the driver, for its reports.
        ->and($driver->context)->toBe(['form_id' => 5, 'pass' => 1]);
});

it('just runs the batch when the driver has no browser to share', function () {
    $driver = Mockery::mock(PdfDriver::class);
    $driver->shouldNotReceive('htmlToPdf');
    app()->instance(PdfDriver::class, $driver);

    expect(app(SubmissionPdfRenderer::class)->withSharedBrowser(fn () => 'done'))->toBe('done');
});

it('propagates a failure from inside the batch', function () {
    app()->instance(PdfDriver::class, Mockery::mock(PdfDriver::class));

    expect(fn () => app(SubmissionPdfRenderer::class)->withSharedBrowser(fn () => throw new RuntimeException('render failed')))
        ->toThrow(RuntimeException::class, 'render failed');
});
