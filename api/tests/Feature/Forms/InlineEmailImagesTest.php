<?php

use App\Events\Forms\FormSubmitted;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Forms\SubmissionImageEmbedder;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Storage;

/**
 * A submitted photo or signature used to arrive as a link the recipient had to
 * click, authenticate for and download. Inlining it puts the thing they were
 * waiting for in front of them.
 *
 * The constraint that shapes every case here is the byte budget. Mail
 * transports reject an oversized message whole rather than trimming it, so an
 * enthusiastic embedder does not produce a heavy email — it produces no email
 * at all. The PDF and the images therefore spend from one shared total, and the
 * PDF is served first because it is the fiscal artifact.
 */
function imageForm($test, string $type = 'files')
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    $form = $test->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'attachment',
            'name' => 'Attachment',
            'type' => $type,
            'required' => false,
        ]],
    ]);

    $form->load('workspace', 'creator');

    return $form;
}

function emailIntegration($test, $form, array $overrides = [])
{
    return $test->createFormIntegration('email', $form->id, array_merge([
        'send_to' => $form->creator->email,
        'sender_name' => 'Formy',
        'subject' => 'New form submission',
        'email_content' => 'New submission',
        'include_submission_data' => true,
    ], $overrides));
}

/** A real 1x1 PNG, so content sniffing sees genuine image bytes. */
function pngBytes(): string
{
    return base64_decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    );
}

/**
 * A PNG header with hostile dimensions but tiny compressed bytes.
 *
 * getimagesizefromstring() reads the IHDR before CRC validation, which mirrors
 * the decompression-bomb shape the embedder has to reject without allocating a
 * giant GD image in the test process.
 */
function pngHeaderWithDimensions(int $width, int $height): string
{
    $bytes = pngBytes();
    $bytes = substr_replace($bytes, pack('N', $width), 16, 4);

    return substr_replace($bytes, pack('N', $height), 20, 4);
}

function animatedPngContainer(): string
{
    $bytes = pngBytes();
    $data = pack('NN', 1, 0);
    $chunkTypeAndData = 'acTL' . $data;
    $animationChunk = pack('N', strlen($data))
        . $chunkTypeAndData
        . pack('N', crc32($chunkTypeAndData));

    // A PNG starts with its 8-byte signature followed by the 25-byte IHDR
    // chunk. APNG declares animation in an acTL chunk before the image data.
    return substr($bytes, 0, 33) . $animationChunk . substr($bytes, 33);
}

function pixelBudgetPng(): string
{
    $image = imagecreatetruecolor(4_000, 4_000);

    ob_start();
    imagepng($image);
    $bytes = (string) ob_get_clean();

    imagedestroy($image);

    return $bytes;
}

function staticGifBytes(): string
{
    return base64_decode('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==');
}

function animatedGifBytes(): string
{
    $static = staticGifBytes();
    $imageDescriptor = strpos($static, "\x2c", 13);

    return substr($static, 0, -1)
        . substr($static, $imageDescriptor, -1)
        . ';';
}

function staticWebpBytes(): string
{
    // A PHP whose GD was compiled without WebP cannot encode this fixture. Only
    // the handful of cases that need a real WebP stop here; the rest of the file
    // keeps running, which is the point of guarding the builder rather than the
    // suite. The development container ships such a GD; CI does not.
    if (! function_exists('imagewebp')) {
        test()->markTestSkipped('This PHP has GD without WebP support, so no WebP fixture can be encoded.');
    }

    $image = imagecreatetruecolor(2, 2);

    ob_start();
    imagewebp($image);
    $bytes = (string) ob_get_clean();

    imagedestroy($image);

    return $bytes;
}

function animatedWebpContainer(): string
{
    $bytes = staticWebpBytes();
    $bytes .= 'ANIM' . pack('V', 6) . str_repeat("\0", 6);

    return substr_replace($bytes, pack('V', strlen($bytes) - 8), 4, 4);
}

function storeUpload($form, string $name, string $bytes): void
{
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $name), $bytes);
}

function renderNotification($test, $form, $integrationData, array $data): string
{
    $notifiable = new AnonymousNotifiable();
    $notifiable->route('mail', $form->creator->email);

    return (new FormEmailNotification(new FormSubmitted($form, $data), $integrationData, 'mail'))
        ->toMail($notifiable)
        ->render();
}

beforeEach(function () {
    Storage::fake();
});

describe('opt-in behaviour', function () {
    it('does not inline anything unless the integration asked for it', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        $html = renderNotification($this, $form, emailIntegration($this, $form), [
            'attachment' => ['photo.png'],
        ]);

        // Existing integrations must not silently start sending heavier mail.
        expect($html)->not->toContain('cid:');
    });

    it('inlines an uploaded image when enabled', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['photo.png']]);

        expect($html)->toContain('cid:formy-');
    });

    it('accepts the loosely typed values the settings blob can hold', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        // One integration only — free plans cap email integrations at one per
        // form — so the flag is flipped on the settings object directly. That is
        // also the shape it really has at read time: `data` round-trips through
        // JSON, so a checkbox can come back as 1 or "1" rather than true.
        $integrationData = emailIntegration($this, $form);

        foreach ([true, 1, '1'] as $truthy) {
            $integrationData->embed_uploaded_images = $truthy;

            expect(renderNotification($this, $form, $integrationData, ['attachment' => ['photo.png']]))
                ->toContain('cid:formy-');
        }

        foreach ([false, 0, '0', null] as $falsy) {
            $integrationData->embed_uploaded_images = $falsy;

            expect(renderNotification($this, $form, $integrationData, ['attachment' => ['photo.png']]))
                ->not->toContain('cid:');
        }
    });

    it('treats an absent flag as off', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        // Integrations saved before this feature existed have no such key.
        $integrationData = emailIntegration($this, $form);
        expect(isset($integrationData->embed_uploaded_images))->toBeFalse();

        expect(renderNotification($this, $form, $integrationData, ['attachment' => ['photo.png']]))
            ->not->toContain('cid:');
    });

    it('inlines a signature, which is the answer the owner is actually waiting for', function () {
        $form = imageForm($this, 'signature');
        storeUpload($form, 'signature.png', pngBytes());

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['signature.png']]);

        expect($html)->toContain('cid:formy-');
    });
});

describe('the body has to be able to show them', function () {
    it('embeds nothing when submission data is switched off', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        // With answers hidden the body never lists a field, so an embedded
        // part would ride along with nothing pointing at it — and several
        // clients then show it as a mystery download beside the message.
        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'include_submission_data' => false,
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['photo.png']]);

        expect($html)->not->toContain('cid:');
    });
});

describe('file type is decided by content', function () {
    it('refuses a PDF that was renamed to look like an image', function () {
        $form = imageForm($this);
        // The respondent controls the filename, so the extension proves nothing.
        storeUpload($form, 'invoice.png', "%PDF-1.4\n%not an image at all");

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['invoice.png']]);

        expect($html)->not->toContain('cid:');
    });

    it('refuses an SVG even though it is nominally an image', function () {
        $form = imageForm($this);
        storeUpload($form, 'logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['logo.svg']]);

        expect($html)->not->toContain('cid:');
    });

    it('refuses an HTML file dressed as an image', function () {
        $form = imageForm($this);
        storeUpload($form, 'x.png', '<html><body><script>alert(1)</script></body></html>');

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['x.png']]);

        expect($html)->not->toContain('cid:');
    });
});

describe('byte budget', function () {
    it('skips an image larger than the single-image ceiling', function () {
        $form = imageForm($this);
        // Valid PNG header followed by enough padding to exceed the per-image
        // cap, so it is the size and not the type that rejects it.
        storeUpload($form, 'huge.png', pngBytes() . str_repeat("\0", 3 * 1024 * 1024));

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['huge.png']]);

        expect($html)->not->toContain('cid:');
    });

    describe('decoded image budget', function () {
        it('rejects a compressed image that expands past the per-image pixel cap', function () {
            $form = imageForm($this);
            storeUpload($form, 'bomb.png', pngHeaderWithDimensions(50_000, 50_000));

            $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                'email_data' => [['file_name' => 'bomb.png']],
            ]], 1024 * 1024);

            expect($contentIds)->toBe([]);
        });

        it('rejects an extreme aspect ratio that cannot produce a truthful Outlook width', function () {
            $form = imageForm($this);
            storeUpload($form, 'needle.png', pngHeaderWithDimensions(1, 20_000_000));

            $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                'email_data' => [['file_name' => 'needle.png']],
            ]], 1024 * 1024);

            expect($contentIds)->not->toHaveKey('needle.png');
        });

        describe('automatic animation containment', function () {
            it('leaves an animated PNG behind its download link', function () {
                $form = imageForm($this);
                storeUpload($form, 'animated.png', animatedPngContainer());

                $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                    'email_data' => [['file_name' => 'animated.png']],
                ]], 1024 * 1024);

                expect($contentIds)->not->toHaveKey('animated.png');
            });

            it('still embeds a complete single-frame GIF', function () {
                $form = imageForm($this);
                storeUpload($form, 'static.gif', staticGifBytes());

                $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                    'email_data' => [['file_name' => 'static.gif']],
                ]], 1024 * 1024);

                expect($contentIds)->toHaveKey('static.gif');
            });

            it('leaves an animated GIF behind its download link', function () {
                $form = imageForm($this);
                storeUpload($form, 'animated.gif', animatedGifBytes());

                $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                    'email_data' => [['file_name' => 'animated.gif']],
                ]], 1024 * 1024);

                expect($contentIds)->not->toHaveKey('animated.gif');
            });

            it('still embeds a complete static WebP', function () {
                $form = imageForm($this);
                storeUpload($form, 'static.webp', staticWebpBytes());

                $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                    'email_data' => [['file_name' => 'static.webp']],
                ]], 1024 * 1024);

                expect($contentIds)->toHaveKey('static.webp');
            });

            it('leaves an animated WebP behind its download link', function () {
                $form = imageForm($this);
                storeUpload($form, 'animated.webp', animatedWebpContainer());

                $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                    'email_data' => [['file_name' => 'animated.webp']],
                ]], 1024 * 1024);

                expect($contentIds)->not->toHaveKey('animated.webp');
            });

            it('rejects bytes appended after a declared WebP container', function () {
                $form = imageForm($this);
                storeUpload($form, 'polyglot.webp', staticWebpBytes() . '<script>alert(1)</script>');

                $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                    'email_data' => [['file_name' => 'polyglot.webp']],
                ]], 1024 * 1024);

                expect($contentIds)->not->toHaveKey('polyglot.webp');
            });
        });

        it('caps aggregate decoded pixels even when compressed bytes stay tiny', function () {
            $form = imageForm($this);
            $files = [];
            $bytes = pixelBudgetPng();

            for ($index = 1; $index <= 3; $index++) {
                $name = "large-{$index}.png";
                storeUpload($form, $name, $bytes);
                $files[] = ['file_name' => $name];
            }

            $contentIds = (new SubmissionImageEmbedder())->prepare($form, [[
                'email_data' => $files,
            ]], 1024 * 1024);

            expect($contentIds)->toHaveCount(2)
                ->and($contentIds)->toHaveKeys(['large-1.png', 'large-2.png'])
                ->and($contentIds)->not->toHaveKey('large-3.png');
        });
    });

    it('stops once the shared budget is spent', function () {
        $form = imageForm($this);
        $embedder = new SubmissionImageEmbedder();

        storeUpload($form, 'a.png', pngBytes());
        storeUpload($form, 'b.png', pngBytes());

        $fields = [[
            'email_data' => [
                ['file_name' => 'a.png', 'label' => 'a.png'],
                ['file_name' => 'b.png', 'label' => 'b.png'],
            ],
        ]];

        // Enough room for the first image only.
        $contentIds = $embedder->prepare($form, $fields, strlen(pngBytes()) + 1);

        expect($contentIds)->toHaveCount(1)
            ->and($contentIds)->toHaveKey('a.png');
    });

    it('embeds nothing when the budget is already exhausted', function () {
        $form = imageForm($this);
        storeUpload($form, 'a.png', pngBytes());

        $fields = [['email_data' => [['file_name' => 'a.png', 'label' => 'a.png']]]];

        expect((new SubmissionImageEmbedder())->prepare($form, $fields, 0))->toBe([]);
        expect((new SubmissionImageEmbedder())->prepare($form, $fields, -1))->toBe([]);
    });

    it('reports the bytes it claimed so the caller can keep accounting', function () {
        $form = imageForm($this);
        storeUpload($form, 'a.png', pngBytes());

        $embedder = new SubmissionImageEmbedder();
        $embedder->prepare($form, [['email_data' => [['file_name' => 'a.png']]]], 1024 * 1024);

        expect($embedder->bytesUsed())->toBe(strlen(pngBytes()));
    });

    it('caps how many images one message will carry', function () {
        $form = imageForm($this);
        $files = [];

        for ($i = 0; $i < 15; $i++) {
            storeUpload($form, "img{$i}.png", pngBytes());
            $files[] = ['file_name' => "img{$i}.png"];
        }

        $contentIds = (new SubmissionImageEmbedder())
            ->prepare($form, [['email_data' => $files]], 10 * 1024 * 1024);

        // Past a handful the message stops being an email and becomes a gallery.
        expect(count($contentIds))->toBeLessThanOrEqual(10);
    });

    it('caps unique storage candidates even when rejected files never embed', function () {
        $form = imageForm($this);
        $files = [];

        for ($index = 1; $index <= 20; $index++) {
            $files[] = ['file_name' => "missing-{$index}.png"];
        }

        storeUpload($form, 'after-cap.png', pngBytes());
        $files[] = ['file_name' => 'after-cap.png'];

        $contentIds = (new SubmissionImageEmbedder())
            ->prepare($form, [['email_data' => $files]], 10 * 1024 * 1024);

        expect($contentIds)->not->toHaveKey('after-cap.png');
    });

    it('embeds a repeated upload only once', function () {
        $form = imageForm($this);
        storeUpload($form, 'same.png', pngBytes());

        $embedder = new SubmissionImageEmbedder();
        $contentIds = $embedder->prepare($form, [
            ['email_data' => [['file_name' => 'same.png']]],
            ['email_data' => [['file_name' => 'same.png']]],
        ], 1024 * 1024);

        expect($contentIds)->toHaveCount(1)
            ->and($embedder->bytesUsed())->toBe(strlen(pngBytes()));
    });
});

describe('resilience', function () {
    it('still renders the email when the file is missing from storage', function () {
        $form = imageForm($this);

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['never-uploaded.png']]);

        // The signed download link is still in the body, so nothing is lost but
        // the convenience of seeing the picture without leaving the inbox.
        expect($html)->not->toContain('cid:')
            ->and($html)->toContain('Attachment')
            ->and($html)->toContain('/submissions/file/');
    });

    it('ignores an empty file', function () {
        $form = imageForm($this);
        storeUpload($form, 'empty.png', '');

        expect((new SubmissionImageEmbedder())
            ->prepare($form, [['email_data' => [['file_name' => 'empty.png']]]], 1024 * 1024))
            ->toBe([]);
    });

    it('ignores entries with no usable file name', function () {
        $form = imageForm($this);

        expect((new SubmissionImageEmbedder())->prepare($form, [
            ['email_data' => [['file_name' => ''], ['file_name' => null], ['label' => 'x']]],
        ], 1024 * 1024))->toBe([]);
    });

    it('ignores fields that carry no uploads at all', function () {
        $form = imageForm($this);

        expect((new SubmissionImageEmbedder())->prepare($form, [
            ['name' => 'Plain', 'value' => 'text'],
        ], 1024 * 1024))->toBe([]);
    });
});

describe('rendering', function () {
    it('uses an opaque content id rather than the original filename', function () {
        $form = imageForm($this);
        // Hebrew, spaces and a quote — none of which belong unescaped in a
        // `cid:` URL or a MIME header.
        storeUpload($form, 'תמונה של "הבית".png', pngBytes());

        $contentIds = (new SubmissionImageEmbedder())
            ->prepare($form, [['email_data' => [['file_name' => 'תמונה של "הבית".png']]]], 1024 * 1024);

        $cid = reset($contentIds);

        expect($cid)->toMatch('/^formy-[0-9a-f]{32}$/');
    });

    it('renders an image that scales down on a narrow screen', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['photo.png']]);

        // Without these a phone photo forces the whole message into horizontal
        // scrolling, and a portrait shot pushes every other answer off-screen.
        expect($html)->toContain('max-width: 100%')
            ->and($html)->toContain('height: auto')
            ->and($html)->toContain('max-height: 420px');
    });

    it('gives the image alt text so it degrades to something readable', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['photo.png']]);

        // Many clients block remote and inline images by default, and a
        // screen reader has nothing else to announce.
        expect($html)->toMatch('/<img[^>]+alt="[^"]+"/');
    });

    it('keeps the download link alongside the preview', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['photo.png']]);

        // The inline copy is a convenience; the full-resolution original still
        // has to be reachable, and a client that blocks inline images has to
        // leave the recipient somewhere to go.
        expect($html)->toContain('cid:formy-')
            ->and($html)->toContain('/submissions/file/');
    });

    it('emits the image as markup rather than as an escaped code sample', function () {
        $form = imageForm($this);
        storeUpload($form, 'photo.png', pngBytes());

        $html = renderNotification($this, $form, emailIntegration($this, $form, [
            'embed_uploaded_images' => true,
        ]), ['attachment' => ['photo.png']]);

        // The body is rendered through Markdown. A blank line or a four-space
        // indent inside the raw-HTML block silently ends it and the rest of the
        // tag is escaped into a <pre><code> sample — which still "contains"
        // cid:, so only checking for the tag itself catches this.
        expect($html)->toContain('<img src="cid:formy-')
            ->and($html)->not->toContain('&lt;img');
    });
});

describe('validation', function () {
    it('accepts the toggle on an email integration', function () {
        $form = imageForm($this);

        expect(\App\Integrations\Handlers\EmailIntegration::getValidationRules($form))
            ->toHaveKey('embed_uploaded_images');
    });
});
