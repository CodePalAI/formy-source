<?php

use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use App\Service\Storage\S3KeyCleaner;
use App\Service\Storage\StorageFileNameParser;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

/**
 * Formy is Hebrew-first, so an uploaded `חוזה שכירות.pdf` must still be called
 * `חוזה שכירות` when the form owner downloads it from the submissions table.
 *
 * Upstream's `S3KeyCleaner` allowlisted ASCII only, which silently deleted every
 * Hebrew (and Arabic/Cyrillic/CJK) character from the storage key: the probe
 * `חוזה שכירות.pdf` came back as `-.pdf`. That contradicted Formy's own
 * `FilenameUrlEncoder::isPlausibleFilename()`, which allows `\p{L}` and is
 * documented as being "in sync with S3KeyCleaner allowed filename characters".
 *
 * These tests pin the Unicode-preserving contract on both sides of that seam.
 */
describe('Hebrew filenames survive storage-key sanitization', function () {
    it('keeps Hebrew letters, digits and spacing in the storage key', function () {
        expect(S3KeyCleaner::sanitize('חוזה שכירות.pdf'))->toBe('חוזה-שכירות.pdf');
        expect(S3KeyCleaner::sanitize('טופס 101.pdf'))->toBe('טופס-101.pdf');
        expect(S3KeyCleaner::sanitize('קובץ_מצורף (2).png'))->toBe('קובץ_מצורף-(2).png');
    });

    it('keeps Hebrew names through the temp-file move', function () {
        $uuid = Str::uuid()->toString();

        expect(StorageFileNameParser::parse("חוזה שכירות_{$uuid}.pdf")->getMovedFileName())
            ->toBe("חוזה-שכירות_{$uuid}.pdf");
    });

    it('still transliterates accented Latin instead of preserving it', function () {
        // Regression guard: the latin map runs before the character filter, so
        // widening the filter must not stop `ñ` collapsing to `n`.
        expect(S3KeyCleaner::sanitize('contrato señor.pdf'))->toBe('contrato-senor.pdf');
        expect(S3KeyCleaner::sanitize('crème brûlée.txt'))->toBe('creme-brulee.txt');
    });

    it('still strips characters that break URLs or object keys', function () {
        // `?`, `#`, `%`, `&`, `+`, `:`, quotes and angle brackets remain illegal.
        expect(S3KeyCleaner::sanitize('דוח?שאלה#עוגן%20&פלוס+.pdf'))
            ->toBe('דוחשאלהעוגן20פלוס.pdf');
        expect(S3KeyCleaner::sanitize('קובץ<script>"\'.png'))
            ->toBe("קובץscript'.png");
    });

    it('strips bidi control characters that could disguise an extension', function () {
        // U+202E (RIGHT-TO-LEFT OVERRIDE) is the classic filename-spoofing
        // character; it is `\p{Cf}`, so it must never survive the filter.
        $spoofed = "invoice\u{202E}fdp.exe";

        expect(S3KeyCleaner::sanitize($spoofed))->toBe('invoicefdp.exe');
        expect(mb_strpos(S3KeyCleaner::sanitize($spoofed), "\u{202E}"))->toBeFalse();
    });

    it('agrees with FilenameUrlEncoder about what a plausible filename is', function () {
        $uuid = Str::uuid()->toString();
        $sanitized = StorageFileNameParser::parse("חוזה שכירות_{$uuid}.pdf")->getMovedFileName();

        expect(FilenameUrlEncoder::isPlausibleFilename($sanitized))->toBeTrue();
        expect(FilenameUrlEncoder::isEncoded(FilenameUrlEncoder::encode($sanitized)))->toBeTrue();
        expect(FilenameUrlEncoder::decode(FilenameUrlEncoder::encode($sanitized)))->toBe($sanitized);
    });

    it('downloads a Hebrew-named upload through the signed route', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        Storage::fake();

        $uuid = Str::uuid()->toString();
        $fileName = StorageFileNameParser::parse("חוזה שכירות_{$uuid}.pdf")->getMovedFileName();
        Storage::put(FileUploadPathService::getFileUploadPath($form->id, $fileName), 'pdf-bytes');

        $form->submissions()->create([
            'form_id' => $form->id,
            'data' => ['files_field' => [$fileName]],
            'status' => FormSubmission::STATUS_COMPLETED,
        ]);

        $signedUrl = URL::signedRoute('open.forms.submissions.file', [
            $form->id,
            FilenameUrlEncoder::encode($fileName),
        ]);

        $this->get($signedUrl)->assertOk();
    });
});
