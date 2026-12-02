<?php

declare(strict_types=1);

/*
|--------------------------------------------------------------------------
| Formy PDF feature configuration
|--------------------------------------------------------------------------
|
| Drives the server-side PDF rendering pipeline that powers attachments,
| webhooks, the thank-you page download button, and (in later phases) PDF
| mapping + e-signature. Toggling `enabled` to false makes the entire
| pipeline a no-op so the existing client-side iframe-print fallback in
| `client/composables/usePdfExport.js` continues to work unchanged.
|
| All keys are env-overridable so production, dev, and CI can pick
| different drivers / chromium binaries without touching code.
*/

return [

    /*
    | Master switch. When false, no jobs are dispatched and no PDFs are
    | generated server-side; the client iframe-print path still works.
    */
    'enabled' => env('FORMY_PDF_ENABLED', false),

    /*
    | Renderer driver. `browsershot` uses headless Chromium via
    | spatie/browsershot. `null` is a no-op driver for environments where
    | Chromium is unavailable (CI without browser, minimal docker images);
    | jobs short-circuit cleanly instead of crashing.
    */
    'driver' => env('FORMY_PDF_DRIVER', 'browsershot'),

    /*
    | Browsershot specifics. `node_binary` and `npm_binary` map to Spatie's
    | `setNodeBinary` / `setNpmBinary`. `chrome_path` is optional; when set
    | we pass it to `setChromePath`. `extra_args` is a CSV of additional
    | Chromium flags (`--no-sandbox` is required inside most docker images).
    */
    'browsershot' => [
        'node_binary' => env('FORMY_PDF_NODE_BINARY'),
        'npm_binary' => env('FORMY_PDF_NPM_BINARY'),
        'node_module_path' => env('FORMY_PDF_NODE_MODULE_PATH'),
        'chrome_path' => env('FORMY_PDF_CHROME_PATH'),
        'extra_args' => array_values(array_filter(array_map(
            // Browsershot's addChromiumArguments() prepends `--` itself, so
            // we strip any leading dashes here to avoid passing
            // `----no-sandbox` to Chromium (which silently fails).
            static fn (string $arg) => ltrim(trim($arg), '-'),
            explode(',', (string) env('FORMY_PDF_CHROME_ARGS', 'no-sandbox,disable-dev-shm-usage'))
        ))),
        'timeout' => (int) env('FORMY_PDF_TIMEOUT', 30),
    ],

    /*
    | Where the PHP renderer fetches the rendered HTML from. The Nuxt
    | server route validates the signed token, fetches form + submission,
    | and returns standalone HTML with inlined `pdf.css`. Keep this an
    | internal-only URL (default points at the Nuxt service inside docker).
    */
    'html_render_url' => env(
        'FORMY_PDF_HTML_RENDER_URL',
        rtrim((string) env('FORMY_PDF_NUXT_INTERNAL_BASE', 'http://client:3000'), '/').'/__pdf/render'
    ),

    'document_service_url' => env(
        'FORMY_PDF_DOCUMENT_SERVICE_URL',
        rtrim((string) env('FORMY_PDF_NUXT_INTERNAL_BASE', 'http://client:3000'), '/').'/__pdf/document'
    ),

    /*
    | Signed-payload (HMAC) settings. `signing_secret` is the only secret
    | that needs to be shared with the Nuxt side; it MUST differ from
    | `app.key` in production (we derive a default from it for dev only).
    | `token_ttl_seconds` defaults to 5 minutes — render tokens are
    | one-shot and short-lived.
    */
    'signing_secret' => env(
        'FORMY_PDF_SIGNING_SECRET',
        hash('sha256', 'formy-pdf:'.((string) env('APP_KEY', 'app-key-missing')))
    ),
    'token_ttl_seconds' => (int) env('FORMY_PDF_TOKEN_TTL_SECONDS', 300),

    /*
    | Storage. PDFs are written under the existing submission filesystem
    | path so signed-URL infrastructure already in `FormSubmissionController`
    | reuses the same disk + access model. The filename is fixed so the
    | same submission always produces the same canonical artifact.
    |
    | This MUST track `config/filesystems.php` ('default' => FILESYSTEM_DRIVER).
    | It previously read `FILESYSTEM_DISK`, an env var this application never
    | sets — so on any deployment that configures s3 via `FILESYSTEM_DRIVER`
    | (including production) the PDF disk silently resolved to the
    | container-local one. `GenerateSubmissionPdfJob` runs on a separate queue
    | worker task, so its output would have been invisible to the API container
    | serving the download and to the queued email attachment.
    | `FILESYSTEM_DISK` is kept as a trailing fallback for self-hosted .env files.
    */
    'disk' => env('FORMY_PDF_DISK', env('FILESYSTEM_DRIVER', env('FILESYSTEM_DISK', 'local'))),
    'filename' => env('FORMY_PDF_FILENAME', 'render.pdf'),

    /*
    | Webhook delivery cap for the optional `pdf_base64` field (Phase 2).
    | When the PDF exceeds this size we fall back to `pdf_url` only. Bytes.
    */
    'webhook_base64_max_bytes' => (int) env('FORMY_PDF_WEBHOOK_BASE64_MAX_BYTES', 5 * 1024 * 1024),

    /*
    | Signed download URL TTL exposed via the public download route /
    | webhook payload. Defaults to 7 days.
    */
    'download_url_ttl_seconds' => (int) env('FORMY_PDF_DOWNLOAD_URL_TTL_SECONDS', 7 * 24 * 60 * 60),

    /*
    | TTL for the *blank form* download URL minted by `FormPdfController`.
    | Deliberately not the key above. That one is for a submission PDF whose
    | link is mailed to a respondent or handed to a webhook, where days are the
    | point. This one is handed to the author's own browser and followed
    | immediately, and the route it unlocks carries no authentication of its
    | own — the signature is the whole of the authorisation. A week of validity
    | on a URL that renders a possibly-draft, possibly-private form, surviving
    | in browser history and proxy logs long after the author's session or
    | workspace access ends, buys nothing and risks something. Seconds.
    */
    'form_download_url_ttl_seconds' => (int) env('FORMY_PDF_FORM_DOWNLOAD_URL_TTL_SECONDS', 60),

    /*
    | TTL for the signed PDF URL embedded in the thank-you-page
    | response when `pdf_settings.show_on_thank_you=true`. Longer than
    | the owner-side download TTL so the queue has time to render the
    | artifact before the respondent clicks the link. Clamped between
    | 60s and 3600s by `ThankYouPagePdfPayload`.
    */
    'thank_you_url_ttl_seconds' => (int) env('FORMY_PDF_THANK_YOU_URL_TTL_SECONDS', 600),

    /*
    | Hard cap on the raw PDF size we are willing to attach to a notification
    | email. Mail transports (SES caps the whole encoded message at 10MB)
    | reject anything larger, which previously killed the entire notification.
    | Base64 inflates bytes by ~4/3, so 7MB raw -> ~9.4MB encoded, leaving room
    | for headers and the HTML body. Above this we send a download link instead.
    */
    'email_attachment_max_bytes' => (int) env('FORMY_PDF_EMAIL_ATTACHMENT_MAX_BYTES', 7 * 1024 * 1024),

    /*
    | Server-side optimisation of uploaded images before they are embedded in
    | the PDF. The headless browser embeds source images verbatim, so a handful
    | of phone photos can balloon the document to tens of megabytes. We
    | downscale and re-encode them first, sharing the budget across every image
    | so a photo-heavy submission yields smaller photos rather than missing
    | ones. Only when an image cannot be made to fit does it degrade to a
    | filename chip.
    */
    'image_optimization' => [
        'enabled' => (bool) env('FORMY_PDF_IMAGE_OPTIMIZATION_ENABLED', true),

        // Longest edge, in pixels. The PDF gallery renders images at roughly
        // 60-90mm wide, so 1400px still exceeds 300 DPI in print.
        'max_dimension' => (int) env('FORMY_PDF_IMAGE_MAX_DIMENSION', 1400),

        // JPEG quality for re-encoded images (0-100).
        'quality' => (int) env('FORMY_PDF_IMAGE_QUALITY', 78),

        // Images already smaller than this are not re-encoded, so small
        // logos and screenshots keep their original fidelity. They are still
        // inlined (byte for byte) rather than fetched by the renderer.
        'skip_below_bytes' => (int) env('FORMY_PDF_IMAGE_SKIP_BELOW_BYTES', 300 * 1024),

        // Combined budget for all optimised images in a single document.
        // Also bounds the JSON POST to the Nuxt render endpoint, since inlined
        // images travel base64-encoded (~4/3 of this value).
        'total_budget_bytes' => (int) env('FORMY_PDF_IMAGE_TOTAL_BUDGET_BYTES', 4 * 1024 * 1024),

        // Refuse to decode images whose pixel count would blow up memory, here
        // or in the browser: past it a stored image prints as its file name
        // and an outside image is left out, never inlined whole or fetched. A
        // GIF counts by the canvas a browser draws, not the screen it declares.
        'max_source_pixels' => (int) env('FORMY_PDF_IMAGE_MAX_SOURCE_PIXELS', 40_000_000),
    ],

    // Images a form shows from outside Formy's storage (an Unsplash cover, a
    // pasted image-block URL, a brand logo on the owner's site). The renderer
    // loads nothing outside storage, so the server fetches these itself, with
    // the webhook SSRF guard, and inlines them. See PdfOutsideImageInliner.
    'outside_images' => [
        'enabled' => (bool) env('FORMY_PDF_OUTSIDE_IMAGES_ENABLED', true),

        // Per image, as downloaded. Larger images print nothing.
        'max_bytes' => (int) env('FORMY_PDF_OUTSIDE_IMAGE_MAX_BYTES', 8 * 1024 * 1024),

        // Wall-clock limit for each request (each redirect hop), connect,
        // headers and body together: the fetch always goes through curl.
        'timeout_seconds' => (int) env('FORMY_PDF_OUTSIDE_IMAGE_TIMEOUT_SECONDS', 5),

        // Wall-clock limit for all of one document's outside images, every
        // image and hop together. Past it the rest print nothing ('deadline').
        'deadline_seconds' => (int) env('FORMY_PDF_OUTSIDE_IMAGE_DEADLINE_SECONDS', 15),

        // Different images fetched for one document; the rest print nothing.
        'max_images' => (int) env('FORMY_PDF_OUTSIDE_IMAGE_MAX_COUNT', 12),

        // Combined size of the inlined outside images in one document.
        'total_budget_bytes' => (int) env('FORMY_PDF_OUTSIDE_IMAGE_TOTAL_BUDGET_BYTES', 3 * 1024 * 1024),
    ],

];
