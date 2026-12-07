<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Services\Pdf\PdfDriver;
use App\Service\Storage\ContentDispositionBuilder;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Throwable;

/**
 * Formy — download a blank form as a PDF.
 *
 * "הורדת PDF" in the editor used to open the browser's print dialog, which
 * surprised customers who expected a file: they got a print preview, had to
 * find "Save as PDF" themselves, and the result was paginated by the browser
 * rather than by us. This renders the same canonical document server-side
 * through Browsershot and streams it as a genuine attachment.
 *
 * The two-step link/download shape mirrors the submission PDF endpoints: the
 * dashboard authorises once and mints a short-lived signed URL, and the
 * browser then follows that URL as a plain navigation, so the download behaves
 * like any other file download (progress, resume, "save as").
 *
 * Unlike a submission PDF there is nothing to cache. A blank form changes
 * every time its author edits it, and a stale copy of a form template is worse
 * than no copy, so every request renders fresh.
 */
class FormPdfController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth', ['except' => ['download']]);
        $this->middleware('signed.public', ['only' => ['download']]);
    }

    /**
     * Mint a short-lived signed URL for this form's blank PDF.
     */
    public function link(Form $form)
    {
        $this->authorize('view', $form);

        if (! config('pdf.enabled', false)) {
            return $this->error([
                'message' => trans('messages.form.pdf_unavailable'),
            ], 404);
        }

        // An environment without a real renderer would hand back a blank page
        // that looks like a successful download. Refuse here, before the client
        // has told anyone a file is on the way — it falls back to the print
        // dialog, which works everywhere and says so.
        if (! app(PdfDriver::class)->producesRealPdfs()) {
            Log::warning('Blank form PDF requested without a real PDF driver', [
                'form_id' => $form->id,
                'driver' => config('pdf.driver', 'null'),
            ]);

            return $this->error([
                'message' => trans('messages.form.pdf_unavailable'),
            ], 503);
        }

        // Its own key, not the submission-PDF one: see `config/pdf.php`.
        $ttl = (int) config('pdf.form_download_url_ttl_seconds', 60);
        if ($ttl <= 0) {
            $ttl = 60;
        }

        return $this->success([
            'url' => URL::temporaryPublicSignedRoute(
                'open.forms.pdf',
                now()->addSeconds($ttl),
                ['form' => $form->id]
            ),
            'expires_in' => $ttl,
        ]);
    }

    /**
     * Render and stream the blank form.
     *
     * Authorisation comes entirely from the `signed.public` middleware — the URL is
     * minted by `link()` above, after `view` has been authorised on the form.
     */
    public function download(Form $form, SubmissionPdfRenderer $renderer)
    {
        if (! config('pdf.enabled', false)) {
            return $this->error([
                'message' => trans('messages.form.pdf_unavailable'),
            ], 404);
        }

        // Re-checked rather than trusted from `link()`: a signed URL minted
        // while Chromium was healthy can be followed after it is not.
        if (! app(PdfDriver::class)->producesRealPdfs()) {
            return $this->error([
                'message' => trans('messages.form.pdf_unavailable'),
            ], 503);
        }

        try {
            $bytes = $renderer->renderForm($form);
        } catch (Throwable $exception) {
            // The client falls back to the print dialog on a failure here, so
            // this is a degraded path rather than a dead end. It is still
            // logged: no Chromium in the image is a deployment problem.
            Log::warning('Blank form PDF render failed', [
                'form_id' => $form->id,
                'error' => $exception->getMessage(),
            ]);

            return $this->error([
                'message' => trans('messages.form.pdf_unavailable'),
            ], 502);
        }

        $filename = $this->filenameFor($form) . '.pdf';

        return response()->streamDownload(function () use ($bytes) {
            echo $bytes;
        }, null, [
            'Content-Type' => 'application/pdf',
            'X-Content-Type-Options' => 'nosniff',
            // A blank form changes every time its author edits it, and the
            // signed URL is short-lived anyway, so no copy of this is safe to
            // keep. Matches the submission PDF route.
            'Cache-Control' => 'private, max-age=0, no-store',
            // Set explicitly rather than left to `streamDownload`: Laravel's
            // own ASCII fallback does not strip path separators, and Hebrew
            // titles transliterate to nothing useful.
            //
            // The name argument above is `null` on purpose. `streamDownload`
            // overwrites `Content-Disposition` from `$headers` whenever it is
            // given a name, so passing one here would silently discard this
            // line and the protection it exists for.
            'Content-Disposition' => ContentDispositionBuilder::attachment($filename),
        ]);
    }

    /**
     * A filename the author will recognise.
     *
     * Only the human part is built here; `ContentDispositionBuilder` handles
     * the RFC 6266 encoding, including the ASCII fallback that non-Latin
     * titles need.
     */
    private function filenameFor(Form $form): string
    {
        $title = trim((string) ($form->title ?? ''));

        if ($title === '') {
            return 'form-' . $form->id;
        }

        // Strip characters that are illegal in a filename on any common OS,
        // and collapse the whitespace they leave behind.
        $safe = preg_replace('/[\/\\\\:*?"<>|\x00-\x1F]+/u', ' ', $title);
        $safe = trim(preg_replace('/\s+/u', ' ', (string) $safe));

        if ($safe === '') {
            return 'form-' . $form->id;
        }

        return Str::limit($safe, 80, '');
    }
}
