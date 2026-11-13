<?php

use App\Events\Forms\FormSubmitted;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Forms\SubmissionImageEmbedder;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Storage;

/**
 * How an inlined image *renders*, as opposed to whether it is attached.
 *
 * Two clients break the naive tag, and both matter for this product:
 *
 * - **Outlook on Windows** renders through Word, which ignores `max-width`
 *   entirely. A 4000px phone photo is drawn at 4000px, and the whole message —
 *   every line of text with it — is pushed off-screen. The only reliable cap is
 *   an HTML `width` attribute.
 * - **Any Hebrew email.** The layout right-aligns every paragraph in the
 *   content cell, but `text-align` does nothing to a block-level box, so a
 *   `display: block` image sits alone on the left while all the text sits on
 *   the right.
 */
function renderedImageForm($test)
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    $form = $test->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'attachment',
            'name' => 'Attachment',
            'type' => 'files',
            'required' => false,
        ]],
    ]);

    $form->load('workspace', 'creator');

    return $form;
}

function renderedImageIntegration($test, $form)
{
    $integrationData = $test->createFormIntegration('email', $form->id, [
        'send_to' => $form->creator->email,
        'sender_name' => 'Formy',
        'subject' => 'New form submission',
        'email_content' => 'New submission',
        'include_submission_data' => true,
    ]);

    $integrationData->embed_uploaded_images = true;

    return $integrationData;
}

function renderImageEmail($test, $form, array $data): string
{
    $notifiable = new AnonymousNotifiable();
    $notifiable->route('mail', $form->creator->email);

    return (new FormEmailNotification(
        new FormSubmitted($form, $data),
        renderedImageIntegration($test, $form),
        'mail'
    ))->toMail($notifiable)->render();
}

/**
 * A real PNG of the requested size, so `getimagesizefromstring()` reads genuine
 * dimensions rather than a hard-coded fixture's.
 */
function pngOfSize(int $width, int $height): string
{
    $image = imagecreatetruecolor($width, $height);

    ob_start();
    imagepng($image);
    $bytes = (string) ob_get_clean();

    imagedestroy($image);

    return $bytes;
}

function storeRenderedUpload($form, string $name, string $bytes): void
{
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $name), $bytes);
}

beforeEach(function () {
    Storage::fake();
});

describe('width attribute for clients that ignore max-width', function () {
    it('caps a photo wider than the content cell', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'wide.png', pngOfSize(4000, 3000));

        $html = renderImageEmail($this, $form, ['attachment' => ['wide.png']]);

        // 570px content cell less 32px of padding on each side.
        expect($html)->toContain('width="506"');
    });

    it('never upscales an image that is already narrow', function () {
        $form = renderedImageForm($this);
        // The size a signature pad really produces.
        storeRenderedUpload($form, 'signature.png', pngOfSize(300, 120));

        $html = renderImageEmail($this, $form, ['attachment' => ['signature.png']]);

        // Stretching 300px to 506px would render the strokes blurry.
        expect($html)->toContain('width="300"');
        expect($html)->not->toContain('width="506"');
    });

    it('keeps the exact width of an image at the cap', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'exact.png', pngOfSize(506, 200));

        $html = renderImageEmail($this, $form, ['attachment' => ['exact.png']]);

        expect($html)->toContain('width="506"');
    });

    it('emits a width for every embedded image, not just the first', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'a.png', pngOfSize(800, 600));
        storeRenderedUpload($form, 'b.png', pngOfSize(200, 150));

        $html = renderImageEmail($this, $form, ['attachment' => ['a.png', 'b.png']]);

        expect($html)->toContain('width="506"');
        expect($html)->toContain('width="200"');
        expect(substr_count($html, '<img src="cid:'))->toBe(2);
    });

    it('declines an image whose dimensions cannot be read', function () {
        $form = renderedImageForm($this);

        // A GIF the sniffer accepts as an image but that carries no usable
        // dimensions once truncated. The tag must survive without a width.
        storeRenderedUpload($form, 'odd.gif', "GIF89a\x01\x00\x01\x00\x00\x00\x00;");

        $html = renderImageEmail($this, $form, ['attachment' => ['odd.gif']]);

        // Inlining makes decoding automatic in the recipient's mail client. A
        // file that cannot even be measured is left behind its download link.
        expect($html)->not->toContain('cid:')
            ->and($html)->not->toContain('width=""')
            ->and($html)->not->toContain('&lt;img');
    });
});

describe('the embedder measures without a mail message', function () {
    it('reports the capped width per filename', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'wide.png', pngOfSize(1200, 800));
        storeRenderedUpload($form, 'small.png', pngOfSize(64, 64));

        $embedder = new SubmissionImageEmbedder();
        $embedder->prepare($form, [
            ['email_data' => [
                ['file_name' => 'wide.png', 'label' => 'wide'],
                ['file_name' => 'small.png', 'label' => 'small'],
            ]],
        ], 10 * 1024 * 1024);

        expect($embedder->displayWidths())->toBe([
            'wide.png' => 506,
            'small.png' => 64,
        ]);
    });

    it('reports nothing when nothing was prepared', function () {
        $form = renderedImageForm($this);

        $embedder = new SubmissionImageEmbedder();
        $embedder->prepare($form, [], 10 * 1024 * 1024);

        expect($embedder->displayWidths())->toBe([]);
    });

    it('omits a file it declined to embed', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'good.png', pngOfSize(100, 100));
        storeRenderedUpload($form, 'notes.pdf', '%PDF-1.4 not an image');

        $embedder = new SubmissionImageEmbedder();
        $embedder->prepare($form, [
            ['email_data' => [
                ['file_name' => 'good.png'],
                ['file_name' => 'notes.pdf'],
            ]],
        ], 10 * 1024 * 1024);

        expect(array_keys($embedder->displayWidths()))->toBe(['good.png']);
    });
});

describe('right-to-left alignment', function () {
    it('uses an inline-level box so text-align can reach it', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'photo.png', pngOfSize(400, 300));

        $html = renderImageEmail($this, $form, ['attachment' => ['photo.png']]);

        // `display: block` would ignore the layout's `text-align: right` and
        // strand the photo on the left of a Hebrew email.
        expect($html)->toContain('display: inline-block');
        expect($html)->not->toContain('style="display: block; width: auto; max-width: 100%; height: auto; max-height: 420px');
    });

    it('keeps the mobile and aspect-ratio guards alongside the width', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'photo.png', pngOfSize(4000, 3000));

        $html = renderImageEmail($this, $form, ['attachment' => ['photo.png']]);

        // `max-width` caps it on a phone; `width: auto` and `height: auto`
        // together are what make a clamped image keep its proportions.
        expect($html)->toContain('max-width: 100%');
        expect($html)->toContain('height: auto');
        expect($html)->toContain('width: auto');
    });

    it('gives every image alternative text for when images are blocked', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'photo.png', pngOfSize(400, 300));

        $html = renderImageEmail($this, $form, ['attachment' => ['photo.png']]);

        expect($html)->toMatch('/<img src="cid:[^"]+" alt="[^"]+"/');
    });
});

describe('the tag survives the Markdown pipeline', function () {
    it('renders as HTML rather than as an escaped code sample', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'photo.png', pngOfSize(400, 300));

        $html = renderImageEmail($this, $form, ['attachment' => ['photo.png']]);

        // A blank line or four-space indent in the template would turn the tag
        // into a `<pre><code>` block — which still contains the text "cid:",
        // so only the escaped form proves it.
        expect($html)->toContain('<img src="cid:');
        expect($html)->not->toContain('&lt;img');
        expect($html)->not->toContain('<code>&lt;img');
    });

    it('puts the width inside the tag, not adrift in the body text', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'photo.png', pngOfSize(4000, 3000));

        $html = renderImageEmail($this, $form, ['attachment' => ['photo.png']]);

        expect($html)->toMatch('/<img src="cid:[^>]*width="506"[^>]*>/');
    });
});

/**
 * Outlook on Windows renders through Word, which supports neither `max-width`
 * nor `max-height`. The width attribute is the only cap it obeys, and it
 * derives the height from that width proportionally — so the width has to be
 * chosen such that the *resulting* height fits too, or a portrait screenshot
 * arrives as a wall of image no matter how narrow the cell is.
 */
describe('the width also enforces the height cap', function () {
    it('narrows a tall portrait photo until its height fits', function () {
        $form = renderedImageForm($this);
        // A phone screenshot: capping on width alone leaves it 1406px tall.
        storeRenderedUpload($form, 'tall.png', pngOfSize(1080, 3000));

        $html = renderImageEmail($this, $form, ['attachment' => ['tall.png']]);

        // 1080 * 420 / 3000 = 151.2, floored.
        expect($html)->toContain('width="151"');
        expect($html)->not->toContain('width="506"');
    });

    it('keeps the rendered height within the cap for any aspect ratio', function () {
        $cases = [
            [1080, 3000],
            [900, 1600],
            [4000, 3000],
            [506, 420],
            [200, 900],
            [1000, 1000],
        ];

        $form = renderedImageForm($this);
        $names = [];

        foreach ($cases as [$width, $height]) {
            $name = "ratio-{$width}x{$height}.png";
            $names[$name] = [$width, $height];
            storeRenderedUpload($form, $name, pngOfSize($width, $height));
        }

        $embedder = new SubmissionImageEmbedder();
        $embedder->prepare($form, [
            ['email_data' => array_map(
                fn ($name) => ['file_name' => $name, 'label' => 'img'],
                array_keys($names),
            )],
        ], 10 * 1024 * 1024);

        $widths = $embedder->displayWidths();

        foreach ($names as $name => [$width, $height]) {
            $rendered = $widths[$name] ?? null;
            expect($rendered)->not->toBeNull("no width measured for {$name}");

            $renderedHeight = $rendered * $height / $width;

            expect($renderedHeight)->toBeLessThanOrEqual(
                420.0,
                "{$name} renders {$renderedHeight}px tall, past the 420px cap",
            );
            expect($rendered)->toBeLessThanOrEqual(506, "{$name} renders wider than the content cell");
            expect($rendered)->toBeLessThanOrEqual($width, "{$name} was upscaled");
            expect($rendered)->toBeGreaterThan(0);
        }
    });

    it('does not narrow an image that already fits both caps', function () {
        $form = renderedImageForm($this);
        storeRenderedUpload($form, 'fits.png', pngOfSize(400, 300));

        $html = renderImageEmail($this, $form, ['attachment' => ['fits.png']]);

        expect($html)->toContain('width="400"');
    });

    it('leaves an extreme-ratio image download-only instead of emitting a zero width', function () {
        $form = renderedImageForm($this);
        // 10 * 420 / 5000 floors to 0. Outlook needs an integer width
        // attribute, so this image has no truthful inline rendering size.
        storeRenderedUpload($form, 'sliver.png', pngOfSize(10, 5000));

        $embedder = new SubmissionImageEmbedder();
        $contentIds = $embedder->prepare($form, [
            ['email_data' => [['file_name' => 'sliver.png', 'label' => 'sliver']]],
        ], 10 * 1024 * 1024);

        expect($contentIds)->toBeEmpty()
            ->and($embedder->displayWidths())->toBeEmpty()
            ->and($embedder->bytesUsed())->toBe(0);
    });

    it('keeps the constant in step with the template it is derived from', function () {
        $template = file_get_contents(
            resource_path('views/mail/form/email-notification.blade.php')
        );

        $reflection = new ReflectionClass(SubmissionImageEmbedder::class);
        $maxHeight = $reflection->getConstant('MAX_DISPLAY_HEIGHT');
        $maxWidth = $reflection->getConstant('MAX_DISPLAY_WIDTH');

        // The width attribute is computed from these, so a template edit that
        // changes the CSS cap without changing the constant would make Outlook
        // and every other client disagree about the size of the same image.
        expect($template)->toContain("max-height: {$maxHeight}px");
        expect($maxWidth)->toBe(506);
        expect($maxHeight)->toBe(420);
    });
});
