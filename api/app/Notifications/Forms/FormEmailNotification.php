<?php

namespace App\Notifications\Forms;

use App\Events\Forms\FormSubmitted;
use App\Models\Forms\FormSubmission;
use App\Open\MentionParser;
use App\Service\Email\MailMarkdown;
use App\Service\Forms\EmailFieldSubmissionCopyService;
use App\Service\Forms\FormSubmissionFormatter;
use App\Service\Forms\SubmissionImageEmbedder;
use App\Service\Forms\SubmissionUrlService;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Symfony\Component\Mime\Email;

class FormEmailNotification extends Notification
{
    /**
     * Form emails render in the platform mail locale, not the recipient's —
     * the templates and the stored subject/body are generated as one piece
     * (see EmailFieldSubmissionCopyService::defaultCopy), so both read the
     * same setting or an English-UI owner ends up with English copy inside a
     * Hebrew shell.
     */
    public $locale;

    public FormSubmitted $event;

    /**
     * Set when the rendered PDF was too large to attach. The body then offers
     * a signed download link instead of the attachment, and — crucially —
     * keeps printing the answers inline so nothing is lost.
     */
    private ?string $pdfDownloadUrl = null;

    /**
     * Raw bytes already committed to attachments on this message.
     *
     * A transport rejects an oversized message outright rather than trimming
     * it, so every attachment has to draw from one shared total instead of
     * each measuring itself in isolation.
     */
    private int $attachedBytes = 0;

    /**
     * Rendered width per embedded filename, so the view can emit a concrete
     * `width` attribute. Outlook ignores `max-width`, so without one a phone
     * photo stretches the message past the viewport.
     *
     * @var array<string, int>
     */
    private array $embeddedImageWidths = [];

    /**
     * Create a new notification instance.
     *
     * @return void
     */
    public function __construct(FormSubmitted $event, private $integrationData)
    {
        $this->event = $event;
        $this->locale = (string) config('formy.mail_locale');
    }

    /**
     * The workspace's custom SMTP settings, but only when they are complete
     * enough to actually build a transport.
     *
     * Both the mailer and the From address must key off this same answer.
     * They used to disagree: the mailer demanded host+port+username+password
     * while the From address needed only `sender_address`, so a workspace
     * that filled in a sender address and nothing else sent through Formy's
     * own SES with a foreign From. SES rejects that outright ("Email address
     * is not verified"), which killed every notification the workspace tried
     * to send — and if it had been accepted it would have been a spoofing
     * vector, since Formy's SES is not authorised for other people's domains.
     *
     * @return array<string, mixed>|null
     */
    private function customSmtpSettings(): ?array
    {
        $workspace = $this->event->form->workspace;
        if (! $workspace || ! $workspace->hasFeature('custom_smtp')) {
            return null;
        }

        $emailSettings = $workspace->settings['email_settings'] ?? [];
        if (! $emailSettings) {
            return null;
        }

        foreach (['host', 'port', 'username', 'password'] as $required) {
            if (empty($emailSettings[$required])) {
                return null;
            }
        }

        return $emailSettings;
    }

    private function getMailer(): string
    {
        $emailSettings = $this->customSmtpSettings();

        if ($emailSettings !== null) {
            config([
                'mail.mailers.custom_smtp.host' => $emailSettings['host'],
                'mail.mailers.custom_smtp.port' => $emailSettings['port'],
                'mail.mailers.custom_smtp.encryption' => array_key_exists('encryption', $emailSettings) ? $emailSettings['encryption'] : 'tls',
                'mail.mailers.custom_smtp.username' => $emailSettings['username'],
                'mail.mailers.custom_smtp.password' => $emailSettings['password']
            ]);

            // Laravel caches mailer instances (and their transport) in long-lived processes
            // like queue workers (Horizon). If workspace SMTP settings change, we must purge
            // the cached mailer so the next send uses the updated config.
            Mail::purge('custom_smtp');
            return 'custom_smtp';
        }

        return config('mail.default');
    }

    /**
     * Get the notification's delivery channels.
     *
     * @param mixed $notifiable
     * @return array
     */
    public function via($notifiable)
    {
        return ['mail'];
    }

    /**
     * Get the mail representation of the notification.
     *
     * @param mixed $notifiable
     * @return \Illuminate\Notifications\Messages\MailMessage
     */
    public function toMail($notifiable)
    {
        $message = (new MailMessage())
            ->mailer($this->getMailer())
            ->replyTo($this->getReplyToEmail($this->event->form->creator->email))
            ->from($this->getFromEmail(), $this->getSenderName())
            ->subject($this->getSubject())
            ->withSymfonyMessage(function (Email $message) {
                $this->addCustomHeaders($message);
            });

        // Whether the PDF actually landed on the message decides how the body
        // reads: with a full PDF copy attached, repeating every answer inline
        // is noise, so the body becomes a short pointer to the attachment.
        $pdfAttached = $this->maybeAttachSubmissionPdf($message);

        $fields = $this->formatSubmissionData(createLinks: true, forMentionParsing: false, forDisplay: true);

        // Runs after the PDF so it can only spend what the PDF left behind. The
        // order is deliberate: an oversized message is rejected whole, and
        // losing the PDF to make room for photographs would be the wrong trade.
        $embeddedImages = $this->maybeEmbedUploadedImages($message, $fields, $pdfAttached);

        $message->markdown('mail.form.email-notification', $this->getMailData($pdfAttached, $fields, $embeddedImages) + [
            'responseUrl' => $this->responseUrlFor($notifiable),
            'responseButtonLabel' => trans(
                $pdfAttached || ! config('pdf.enabled', false)
                    ? 'messages.mail.view_response_button'
                    : 'messages.mail.view_response_pdf_button'
            ),
        ]);

        return $message;
    }

    /**
     * The dashboard link to this one response, for the form's own people only.
     *
     * The same notification class carries respondent copies and any address an
     * owner typed into "send to" (an accountant, a partner, an answer from the
     * form). The link itself is behind sign-in, so it leaks nothing, but to
     * anyone outside the workspace it is a dead end, and to a respondent it is
     * a hint that someone else reads their answers in a dashboard. So the
     * button is offered only when the address this message goes to belongs to
     * a member of the form's workspace, and never on a submission copy, even
     * when a member filled the form in themselves.
     */
    private function responseUrlFor(mixed $notifiable): ?string
    {
        $form = $this->event->form;
        $submissionId = $this->event->data['submission_id'] ?? null;
        if ($this->isSubmissionCopy() || ! filled($form->slug)
            || (! is_int($submissionId) && ! (is_string($submissionId) && ctype_digit($submissionId)))) {
            return null;
        }

        $recipient = is_object($notifiable) && method_exists($notifiable, 'routeNotificationFor')
            ? $notifiable->routeNotificationFor('mail', $this)
            : null;
        if (is_array($recipient)) {
            // `[email => name]` or a plain list of addresses.
            $first = array_key_first($recipient);
            $recipient = is_string($first) ? $first : ($recipient[$first] ?? null);
        }
        if (! is_string($recipient) || trim($recipient) === '' || ! $form->workspace) {
            return null;
        }

        $isMember = $form->workspace->users()
            ->whereRaw('LOWER(users.email) = ?', [mb_strtolower(trim($recipient))])
            ->exists();
        if (! $isMember) {
            return null;
        }

        // The app's own host, never the form's custom domain: a custom domain
        // serves only the public form and turns any dashboard path away.
        return front_url('/forms/'.rawurlencode($form->slug).'/show/submissions?view='.(int) $submissionId);
    }

    /**
     * Whether this integration asked for uploaded images to be shown inline.
     *
     * Off unless explicitly enabled. Inlining changes what the message weighs
     * and how it looks, so it is not something an existing integration should
     * start doing on its own.
     */
    private function integrationWantsInlineImages(): bool
    {
        $setting = $this->integrationData->embed_uploaded_images ?? null;

        if ($setting === null) {
            return false;
        }

        // Stored as JSON and validated loosely, so it can come back as 1, "1"
        // or "true" rather than a real bool.
        return filter_var($setting, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) === true;
    }

    /**
     * Inlines uploaded images when the integration opted in and the message can
     * still afford them.
     *
     * @return array<string, string> filename => content id
     */
    private function maybeEmbedUploadedImages(MailMessage $message, array $fields, bool $pdfAttached): array
    {
        if (! $this->integrationWantsInlineImages()) {
            return [];
        }

        // The body only draws images where it draws answers. With the PDF
        // attached it collapses to a pointer at the attachment, and with
        // submission data switched off it never lists fields at all — in both
        // cases embedding would put bytes on the message that nothing refers
        // to, which some clients then surface as a stray download.
        if ($pdfAttached || ! ($this->integrationData->include_submission_data ?? false)) {
            return [];
        }

        // The same ceiling the PDF answers to. A transport rejects the whole
        // message when it runs over, so both kinds of attachment have to be
        // measured against one number rather than each against its own.
        $budget = (int) config('pdf.email_attachment_max_bytes') - $this->attachedBytes;

        if ($budget <= 0) {
            return [];
        }

        try {
            $embedder = new SubmissionImageEmbedder();
            $contentIds = $embedder->prepare($this->event->form, $fields, $budget);

            if ($contentIds === []) {
                return [];
            }

            $this->attachedBytes += $embedder->bytesUsed();
            $this->embeddedImageWidths = $embedder->displayWidths();

            $message->withSymfonyMessage(function (Email $email) use ($embedder) {
                $embedder->attachTo($email);
            });

            return $contentIds;
        } catch (\Throwable $exception) {
            // The links are already in the body, so the recipient loses nothing
            // but the convenience.
            Log::warning('Formy mail: inline image embedding failed', [
                'form_id' => $this->event->form->id ?? null,
                'error' => $exception->getMessage(),
            ]);

            return [];
        }
    }

    private function isSubmissionCopy(): bool
    {
        return ($this->integrationData?->purpose ?? null) === EmailFieldSubmissionCopyService::PURPOSE;
    }

    private function integrationWantsPdf(array $settings): bool
    {
        // Stored as JSON and validated loosely, so it can come back as 1, "1"
        // or "true" rather than a real bool. Only a genuinely absent value
        // falls through to the form-wide toggles.
        $perIntegration = $this->integrationData?->attach_pdf ?? null;
        if ($perIntegration !== null) {
            $decided = filter_var($perIntegration, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            if ($decided !== null) {
                return $decided;
            }
        }

        return ! empty($settings['attach_to_owner_email'])
            || ! empty($settings['attach_to_respondent_email']);
    }

    /**
     * Formy PDF feature (Phase 2): attach the rendered submission PDF
     * to the email when the form has opted in. Failures here are
     * intentionally swallowed (logged-only) — the email itself is the
     * primary delivery channel and must not be blocked by a PDF read
     * error. The artifact is generated by GenerateSubmissionPdfListener
     * + GenerateSubmissionPdfJob earlier in the pipeline.
     *
     * NOTE: `EmailIntegration` uses the same notification class for both
     * owner-targeted and respondent-targeted email integrations (the only
     * difference is `send_to`). `data.attach_pdf` therefore decides per
     * integration when it is set; integrations created before that field
     * existed fall back to the form-wide toggles.
     */
    private function maybeAttachSubmissionPdf(MailMessage $message): bool
    {
        if (! config('pdf.enabled', false)) {
            return false;
        }

        $settings = (array) ($this->event->form->pdf_settings ?? []);
        if (empty($settings['enabled'])) {
            return false;
        }
        if (! $this->integrationWantsPdf($settings)) {
            return false;
        }

        $submissionId = $this->event->data['submission_id'] ?? null;
        if (! $submissionId) {
            return false;
        }

        $submission = FormSubmission::find($submissionId);
        if (! $submission || empty($submission->pdf_path)) {
            return false;
        }

        try {
            $disk = Storage::disk(config('pdf.disk'));
            if (! $disk->exists($submission->pdf_path)) {
                return false;
            }
            $bytes = \App\Services\Pdf\SignedPdfArtifact::appliesTo($submission)
                ? \App\Services\Pdf\SignedPdfArtifact::readCurrentBytes($submission)
                : $disk->get($submission->pdf_path);
            if ($bytes === null || $bytes === '') {
                return false;
            }

            // Mail transports cap the whole encoded message (SES at 10MB) and
            // reject anything larger outright, which previously failed the
            // entire notification — recipients silently got nothing at all.
            // Delivering the email without the attachment, plus a link, is
            // strictly better than delivering nothing.
            $maxBytes = (int) config('pdf.email_attachment_max_bytes');
            if ($maxBytes > 0 && strlen($bytes) > $maxBytes) {
                $this->pdfDownloadUrl = $this->buildPdfDownloadUrl($submission);

                Log::warning('Formy PDF: attachment too large, sent download link instead', [
                    'form_id' => $this->event->form->id ?? null,
                    'submission_id' => $submissionId,
                    'bytes' => strlen($bytes),
                    'max_bytes' => $maxBytes,
                ]);

                return false;
            }

            $message->attachData(
                $bytes,
                trans('messages.form_submission.pdf_filename_suffix') . '-' . $submission->id . '.pdf',
                ['mime' => 'application/pdf']
            );

            $this->attachedBytes += strlen($bytes);

            return true;
        } catch (\Throwable $e) {
            $this->pdfDownloadUrl = $this->buildPdfDownloadUrl($submission);
            Log::warning('Formy PDF: email attachment failed', [
                'form_id' => $this->event->form->id ?? null,
                'submission_id' => $submissionId,
                'error' => $e->getMessage(),
            ]);
        }

        return false;
    }

    /**
     * Mint a signed, login-free download URL for the submission PDF.
     *
     * Uses the same public route the dashboard and confirmation page use
     * (`signed` middleware, no `auth.multi`), so it works for a respondent or
     * an accountant who has no Formy account. Returns null if minting fails —
     * the body then falls back to inline answers rather than a broken link.
     */
    private function buildPdfDownloadUrl(FormSubmission $submission): ?string
    {
        try {
            $ttl = (int) config('pdf.download_url_ttl_seconds', 60);
            if ($ttl <= 0) {
                $ttl = 60;
            }

            return URL::temporaryPublicSignedRoute(
                'open.forms.submissions.pdf',
                now()->addSeconds($ttl),
                ['form' => $this->event->form->id, 'submission' => $submission->id]
            );
        } catch (\Throwable $e) {
            Log::warning('Formy PDF: could not mint fallback download URL', [
                'form_id' => $this->event->form->id ?? null,
                'submission_id' => $submission->id,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * @param  bool  $forDisplay  Isolate values the bidi algorithm would reverse
     *                            (dates with a time, ranges). Only safe for the
     *                            rendered body — never for values that end up in
     *                            a mail header such as reply-to or the subject.
     */
    private function formatSubmissionData(bool $createLinks = true, bool $forMentionParsing = false, bool $forDisplay = false): array
    {
        $formatter = (new FormSubmissionFormatter($this->event->form, $this->event->data))
            ->withSubmissionMeta($this->event->meta)
            ->outputStringsOnly()
            ->useSignedUrlForFiles();

        if ($createLinks) {
            $formatter->createLinks();
        }
        if ($forDisplay) {
            $formatter->isolateRtlUnsafeValues();
        }
        if ($forMentionParsing || ($this->integrationData->include_hidden_fields_submission_data ?? false)) {
            $formatter->showHiddenFields();
        }

        return $formatter->getFieldsWithValue();
    }

    /**
     * Whether the transport that will actually carry this message is allowed to
     * use the given address as its From.
     *
     * Only enforced when `formy.managed_mail_transport` is on, i.e. tenants
     * share the platform's mail account. A workspace on its own SMTP owns the
     * transport, so anything goes.
     *
     * Otherwise nothing tenant-supplied is honoured — not even an address on
     * the platform's own sending domain. Allowing that would let any tenant
     * send fully SPF/DKIM/DMARC-aligned mail as `support@` or `billing@` the
     * platform domain, with tenant-controlled recipients and body: a perfect
     * phishing primitive wearing our own signature. The tenant's address is
     * still reachable — getReplyToEmail() puts it in Reply-To.
     *
     * Real self-hosted installs keep upstream OpnForm behaviour.
     */
    private function canSendAs(string $email): bool
    {
        if (! config('formy.managed_mail_transport')) {
            return true;
        }

        return $this->customSmtpSettings() !== null;
    }

    private function getFromEmail(): string
    {
        $emailSettings = $this->customSmtpSettings();

        if ($emailSettings !== null && ! empty($emailSettings['sender_address'])) {
            return $emailSettings['sender_address'];
        }

        // A sender address without a usable SMTP transport is not something we
        // can honour: the message would leave through Formy's own provider,
        // which is not authorised to send as that domain. Fall through to the
        // platform address and say so, rather than failing every send.
        $workspace = $this->event->form->workspace;
        $configuredSender = data_get($workspace, 'settings.email_settings.sender_address');
        if ($emailSettings === null && ! empty($configuredSender)) {
            Log::warning('Formy mail: ignoring workspace sender address without complete SMTP settings', [
                'workspace_id' => $workspace?->id,
                'form_id' => $this->event->form->id ?? null,
            ]);
        }

        if (
            config('app.self_hosted')
            && isset($this->integrationData->sender_email)
            && $this->validateEmail($this->integrationData->sender_email)
        ) {
            if ($this->canSendAs($this->integrationData->sender_email)) {
                return $this->integrationData->sender_email;
            }

            Log::warning('Formy mail: ignoring integration sender email the mail transport cannot authorise', [
                'form_id' => $this->event->form->id ?? null,
                'sender_email' => $this->integrationData->sender_email,
            ]);
        }

        $baseEmail = config('mail.form_from_address') ?: config('mail.from.address');
        if (!config('app.self_hosted')) {
            // Insert timestamp before the @ to prevent email grouping
            $parts = explode('@', $baseEmail);
            return $parts[0] . '+' . time() . '@' . $parts[1];
        }

        return $baseEmail;
    }

    private function getSenderName(): string
    {
        $parser = new MentionParser($this->integrationData->sender_name ?? config('app.name'), $this->formatSubmissionData(false, true));
        return $parser->parseAsText();
    }

    private function getReplyToEmail($default): string
    {
        $replyTo = $this->integrationData->reply_to ?? null;
        if ($replyTo) {
            $parsedReplyTo = $this->parseReplyTo($replyTo);
            if ($parsedReplyTo && $this->validateEmail($parsedReplyTo)) {
                return $parsedReplyTo;
            }
        }
        return $default;
    }

    private function parseReplyTo(string $replyTo): ?string
    {
        $parser = new MentionParser($replyTo, $this->formatSubmissionData(false, true));
        return $parser->parseAsText();
    }

    private function getSubject(): string
    {
        // Only a managed submission copy is addressed to the respondent; an
        // owner notification with no subject of its own must not be worded as
        // if the owner were the one who filled the form in.
        $defaultSubject = trans(
            $this->isSubmissionCopy()
                ? 'messages.notifications.submission_copy'
                : 'messages.notifications.new_submission_subject',
            ['form' => $this->event->form->title ?? '']
        );
        $parser = new MentionParser($this->integrationData->subject ?? $defaultSubject, $this->formatSubmissionData(false, true));
        return $parser->parseAsText();
    }

    private function addCustomHeaders(Email $message): void
    {
        $formId = $this->event->form->id;
        $submissionId = $this->event->data['submission_id'] ?? 'unknown';
        $hashedSubmissionId = md5($submissionId);
        $domain = Str::after(config('app.url'), '://');

        // Create a unique Message-ID for each submission (without timestamp)
        $messageId = "<form-{$formId}-submission-{$hashedSubmissionId}@{$domain}>";

        // Add our custom Message-ID as X-Custom-Message-ID
        $message->getHeaders()->addTextHeader('X-Custom-Message-ID', $messageId);

        // Add X-Entity-Ref-ID header for Google+ notifications
        $message->getHeaders()->addTextHeader('X-Entity-Ref-ID', $messageId);

        // Add References header with the same value as Message-ID
        // This ensures emails are only threaded by submission ID, not by form ID
        $message->getHeaders()->addTextHeader('References', $messageId);

        // Add a unique Thread-Index to further prevent grouping
        $threadIndex = base64_encode(pack('H*', md5($formId . $submissionId)));
        $message->getHeaders()->addTextHeader('Thread-Index', $threadIndex);
    }

    private function getMailData(bool $pdfAttached = false, ?array $fields = null, array $embeddedImages = []): array
    {
        $form = $this->event->form;
        $canBrandEmail = $form->hasFeature('email_appearance');

        $emailAppearance = $canBrandEmail ? [
            'logoUrl' => $this->integrationData->logo_url ?? null,
            'fontFamily' => $this->integrationData->font_family ?? null,
            'fontColor' => $this->integrationData->font_color ?? null,
            'outerBackgroundColor' => $this->integrationData->outer_background_color ?? null,
            'innerBackgroundColor' => $this->integrationData->inner_background_color ?? null,
        ] : [];

        return [
            'emailContent' => $this->getEmailContent(),
            'fields' => $fields ?? $this->formatSubmissionData(createLinks: true, forMentionParsing: false, forDisplay: true),
            'form' => $form,
            'integrationData' => $this->integrationData,
            'noBranding' => $form->no_branding,
            'editSubmissionUrl' => $this->respondentEditUrl(),
            'emailAppearance' => $emailAppearance,
            'pdfAttached' => $pdfAttached,
            'pdfDownloadUrl' => $this->pdfDownloadUrl,
            'pdfDownloadValidity' => $this->pdfDownloadValidityLabel(),
            'embeddedImages' => $embeddedImages,
            'embeddedImageWidths' => $this->embeddedImageWidths,
            'paymentSummary' => $this->paymentSummary(),
        ];
    }

    /**
     * "שולם ₪180 · 3 תשלומים · עסקה 123456" when the response's payment was
     * verified. A response that owes a payment is announced only then, so
     * this is the email's first word on the money.
     */
    private function paymentSummary(): ?string
    {
        $submissionId = $this->event->data['submission_id'] ?? null;
        if (!is_int($submissionId) && !(is_string($submissionId) && ctype_digit($submissionId))) {
            return null;
        }

        return \App\Service\Payments\PaymentFacts::summary(
            \App\Models\Payments\FormPayment::query()
                ->where('form_id', $this->event->form->id)
                ->where('form_submission_id', (int) $submissionId)
                ->with('paidAttempt')
                ->first()
        );
    }

    /**
     * Human-readable lifetime of the fallback download link, so the recipient
     * knows to save the file rather than discovering a dead link later.
     */
    private function pdfDownloadValidityLabel(): string
    {
        $ttl = (int) config('pdf.download_url_ttl_seconds', 60);
        if ($ttl <= 0) {
            $ttl = 60;
        }

        $days = (int) floor($ttl / 86400);
        if ($days >= 1) {
            return trans_choice('messages.mail.pdf_link_validity_days', $days, ['count' => $days]);
        }

        $hours = max(1, (int) round($ttl / 3600));

        return trans_choice('messages.mail.pdf_link_validity_hours', $hours, ['count' => $hours]);
    }

    private function getEmailContent(): string
    {
        // The owner's content is a raw-HTML block inside a Markdown mail, and a
        // blank line typed into an answer would end that block and turn the rest
        // of the answer into live Markdown links and images. MentionParser hands
        // values back as HTML (that is how link answers render), so nl2br()
        // keeps the answer's lines visible and htmlBlock() keeps it in the block.
        $data = array_map(function (array $field): array {
            if (isset($field['value']) && is_string($field['value'])) {
                $value = ($field['type'] ?? null) === 'rich_text' ? $field['value'] : nl2br($field['value']);
                $field['value'] = MailMarkdown::htmlBlock($value);
            }

            return $field;
        }, $this->formatSubmissionData(createLinks: true, forMentionParsing: true, forDisplay: true));
        $parser = new MentionParser($this->integrationData->email_content ?? '', $data);
        $html = $parser->parse();

        return $this->convertResizeAlignmentToInlineStyles($html);
    }

    /**
     * Convert quill-resize-module CSS classes to inline styles for email client compatibility.
     * Email clients often strip class-based styles; inline styles are required.
     */
    private function convertResizeAlignmentToInlineStyles(string $html): string
    {
        $alignments = [
            'ql-resize-style-left' => 'float:left; margin:0 1em 1em 0;',
            'ql-resize-style-right' => 'float:right; margin:0 0 1em 1em;',
            'ql-resize-style-center' => 'display:block; margin:auto; text-align:center;',
            'ql-resize-style-full' => 'width:100% !important;',
        ];

        foreach ($alignments as $class => $inlineStyle) {
            $html = preg_replace_callback(
                '/<([a-z]+)([^>]*\bclass\s*=\s*["\']([^"\']*' . preg_quote($class, '/') . '[^"\']*)["\'])([^>]*)>/i',
                function ($m) use ($class, $inlineStyle) {
                    $tagName = $m[1];
                    $beforeClass = $m[2];
                    $classes = $m[3];
                    $after = $m[4];

                    $newClasses = preg_replace('/\s*' . preg_quote($class, '/') . '\s*/', ' ', $classes);
                    $newClasses = trim(preg_replace('/\s+/', ' ', $newClasses));

                    $style = $inlineStyle;
                    if (preg_match('/style\s*=\s*["\']([^"\']*)["\']/', $beforeClass . $after, $sm)) {
                        $style = $inlineStyle . $sm[1];
                        $beforeClass = preg_replace('/\s*style\s*=\s*["\'][^"\']*["\']/', '', $beforeClass);
                        $after = preg_replace('/\s*style\s*=\s*["\'][^"\']*["\']/', '', $after);
                    }

                    $beforeClass = preg_replace('/\s*class\s*=\s*["\'][^"\']*["\']/', '', $beforeClass);
                    $classAttr = $newClasses !== '' ? ' class="' . $newClasses . '"' : '';

                    return '<' . $tagName . $beforeClass . $classAttr . ' style="' . $style . '"' . $after . '>';
                },
                $html
            );
        }

        return $html;
    }

    /**
     * The respondent's edit link, when this email offers one. Built where the
     * thank-you page, the chat notifications and the webhook build theirs, so a
     * signed response, whose edit would be refused, is not offered one either.
     */
    private function respondentEditUrl(): ?string
    {
        $form = $this->event->form;
        $submissionId = $this->event->data['submission_id'] ?? null;
        if (! ($this->integrationData->link_edit_submission ?? false) || ! $form->editable_submissions
            || (! is_int($submissionId) && ! (is_string($submissionId) && ctype_digit($submissionId)))) {
            return null;
        }

        return SubmissionUrlService::respondentEditUrl($form, (int) $submissionId);
    }

    public static function validateEmail($email): bool
    {
        return (bool)filter_var($email, FILTER_VALIDATE_EMAIL);
    }
}
