<?php

namespace App\Integrations\Handlers;

use App\Models\Integration\FormIntegration;
use App\Events\Forms\FormSubmitted;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Forms\FormSubmissionFormatter;
use App\Service\Forms\RepeaterDisplay;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Email\EmailPlainTextRenderer;
use App\Service\Forms\SubmissionUrlService;
use App\Service\Observability\AutomationDeliveryReporter;
use App\Service\Privacy\FormPrivacyPolicy;
use App\Service\Security\PublicWebhookUrl;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

abstract class AbstractIntegrationHandler
{
    protected $form = null;
    protected $submissionData = null;
    protected array $submissionMeta = [];
    protected $integrationData = null;
    protected $provider = null;

    /**
     * Why this run finished without doing anything. A run that was filtered
     * out by its logic, or had nothing to send to, used to record a plain
     * green success — which made "the integration is on but nothing arrives"
     * impossible to tell apart from "it delivered fine".
     */
    protected ?string $skipReason = null;

    public function __construct(
        protected FormSubmitted $event,
        protected FormIntegration $formIntegration,
        protected array $integration
    ) {
        $this->form = $event->form;
        $this->submissionData = $event->data;
        $this->submissionMeta = $event->meta;

        // A protective privacy preset pins the notification-content settings
        // before any handler reads them. Every handler resolves its settings
        // from this one property, so masking here covers email, Slack,
        // Discord, Telegram and the webhook family at once — and a handler
        // added later inherits it without having to know about privacy.
        //
        // The handlers read these with `Arr::get($settings, $key, true)`,
        // defaulting answer content *on*. That default is right for an
        // ordinary form and wrong for a protected one, which is why the preset
        // pins the values rather than trusting each owner to have found every
        // checkbox.
        $this->integrationData = FormPrivacyPolicy::maskIntegrationData(
            $this->form,
            $formIntegration->data
        );

        $this->provider = $formIntegration->provider;
    }

    protected function getProviderName(): string
    {
        return $this->integration['name'] ?? '';
    }

    protected function logicConditionsMet(): bool
    {
        if (!$this->formIntegration->logic || empty((array) $this->formIntegration->logic)) {
            return true;
        }
        return FormLogicConditionChecker::conditionsMet(
            json_decode(json_encode($this->formIntegration->logic), true),
            $this->submissionData
        );
    }

    protected function shouldRun(): bool
    {
        return $this->logicConditionsMet();
    }

    protected function getWebhookUrl(): ?string
    {
        return '';
    }

    /**
     * Default webhook payload. Can be changed in child classes.
     */
    protected function getWebhookData(): array
    {
        return static::shapeWebhookData(
            self::formatWebhookData($this->form, $this->submissionData, $this->submissionMeta)
        );
    }

    /**
     * The handler-specific trim applied to a formatted payload just before it
     * leaves. Static, and deliberately separate from `getWebhookData()`, so a
     * caller holding only a form and a submission - the sample-data endpoint
     * an automation platform polls to build its field mapping - can produce
     * the exact shape a real delivery will carry. When this lived inside the
     * instance method, that endpoint returned keys the webhook then never
     * sent, and every mapping built against them silently resolved to empty.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public static function shapeWebhookData(array $data): array
    {
        return $data;
    }

    final public function run(): void
    {
        if ($this->runsAfterCommit() && DB::transactionLevel() > 0) {
            DB::afterCommit(fn () => $this->execute());

            return;
        }

        $this->execute();
    }

    protected function runsAfterCommit(): bool
    {
        return false;
    }

    private function execute(): void
    {
        try {
            $this->handle();
            $this->recordEvent($this->successEvent());
        } catch (\Exception $e) {
            $diagnosticData = $this->extractDiagnosticDataFromException($e);
            $this->recordEvent($this->failureEvent($e));
            $this->reportFailure($e, $diagnosticData);
        }
    }

    /**
     * How a failed run is reported beyond the integration's own event history.
     *
     * The default line travels the `stack` log channel, whose Sentry leg turns
     * it into one shared "Integration failed" issue. A handler whose failures
     * need to be told apart in Sentry overrides this, and must then not also
     * log at error level, or every failure is billed and grouped twice.
     *
     * @param  array<string, mixed>  $diagnosticData
     */
    protected function reportFailure(\Exception $exception, array $diagnosticData): void
    {
        Log::error('Integration failed', array_merge([
            'form_id' => $this->form->id,
            'integration_id' => $this->formIntegration->id,
        ], $diagnosticData));
    }

    protected function recordEvent(array $event): void
    {
        $this->formIntegration->events()->create($event);
    }

    protected function failureEvent(\Exception $exception): array
    {
        return [
            'status' => FormIntegrationsEvent::STATUS_ERROR,
            'data' => $this->extractEventDataFromException($exception),
        ];
    }

    public function created(): void
    {
        //
    }

    /**
     * The event a completed run records. Handlers that can finish without
     * actually doing anything override this so the history says so instead of
     * showing a green success nobody can diagnose.
     *
     * @return array<string, mixed>
     */
    protected function successEvent(): array
    {
        if ($this->skipReason !== null) {
            return [
                'status' => FormIntegrationsEvent::STATUS_SKIPPED,
                'data' => ['reason' => $this->skipReason],
            ];
        }

        return ['status' => FormIntegrationsEvent::STATUS_SUCCESS];
    }

    /**
     * Record that this run intentionally did nothing. The reason is a key the
     * client translates, so keep it stable.
     */
    protected function skip(string $reason): void
    {
        $this->skipReason = $reason;
    }

    /**
     * Formatted fields with every HTML answer turned into text.
     *
     * A rich-text answer reaches the formatter as HTML and is flagged
     * `value_is_html` for the mail views that render it. A chat message is
     * text, so the same answer arrived as "<p>…</p>" with its tags printed.
     *
     * @param  array<int, array<string, mixed>>  $fields
     * @return array<int, array<string, mixed>>
     */
    protected static function htmlAnswersAsText(array $fields): array
    {
        return array_map(function (array $field) {
            if (!empty($field['value_is_html']) && is_string($field['value'] ?? null)) {
                $field['value'] = app(EmailPlainTextRenderer::class)->fromHtml($field['value']);
                unset($field['value_is_html']);
            }

            return $field;
        }, $fields);
    }

    /**
     * Default handle. Can be changed in child classes.
     */
    public function handle(): void
    {
        if (!$this->shouldRun()) {
            $this->skip('conditions_not_met');

            return;
        }

        $url = $this->getWebhookUrl();

        Http::throw()
            ->withOptions(PublicWebhookUrl::requestOptions($url))
            ->post($url, $this->getWebhookData());
    }

    abstract public static function getValidationRules(?Form $form): array;

    public static function isOAuthRequired(): bool
    {
        return false;
    }

    public static function getValidationAttributes(): array
    {
        return [];
    }

    public static function formatWebhookData(Form $form, array $submissionData, array $submissionMeta = []): array
    {
        $formatter = (new FormSubmissionFormatter($form, $submissionData))
            ->withSubmissionMeta($submissionMeta)
            ->useSignedUrlForFiles()
            ->showHiddenFields();

        // Old format - kept for retro-compatibility
        $oldFormatData = [];
        $formattedData = [];
        $fieldsWithValue = $formatter->getFieldsWithValue();

        foreach ($fieldsWithValue as $field) {
            $oldFormatData[$field['name']] = $field['value'];
            // New format using ID
            $formattedData[$field['id']] = [
                'value' => $field['value'],
                'name' => $field['name'],
                'type' => $field['type']
            ];

            // A group's value is a list of objects keyed by child field id.
            // The ids alone tell a receiver nothing, and an automation author
            // should not have to open the form editor to find out what `cat`
            // means - so the child names and types travel with it.
            if (isset($field['repeater_schema'])) {
                $formattedData[$field['id']]['fields'] = $field['repeater_schema'];

                // The deprecated name-keyed block is the readable one, and an
                // array of objects is not readable. Kept as a summary string
                // so an existing consumer of that block sees a value rather
                // than a nested structure it was never built to parse.
                $oldFormatData[$field['name']] = RepeaterDisplay::line(
                    is_array($field['value']) ? $field['value'] : [],
                    $field['repeater_schema']
                );
            }
        }

        $data = [
            'form_id' => $form->id,
            'form_title' => $form->title,
            'form_slug' => $form->slug,
            'submission' => $oldFormatData,
            'data' => $formattedData,
            'message' => __('messages.integration_handler.submission_field_deprecated')
        ];
        if (isset($submissionData['submission_id'])) {
            $data['submission_id'] = $submissionData['submission_id'];
        }
        if ($form->hasFeature('editable_submissions') && $form->editable_submissions && isset($submissionData['submission_id'])
            && ($editLink = SubmissionUrlService::respondentEditUrl($form, $submissionData['submission_id'])) !== null) {
            $data['edit_link'] = $editLink;
        }

        // Campaign attribution rides alongside the answers rather than inside
        // them, so an automation can route on campaign without a field named
        // `utm_source` existing on the form. Omitted when there is none.
        $attribution = $submissionMeta['attribution'] ?? null;
        if (is_array($attribution) && !empty($attribution)) {
            $data['attribution'] = $attribution;
        }

        // Formy payments: what the server verified with the provider, so an
        // automation can act on "paid" without trusting the browser.
        if ($payment = \App\Service\Payments\PaymentFacts::payload(self::submissionPayment($form, $submissionData))) {
            $data['payment'] = $payment;
        }

        // Formy PDF feature: append `pdf_url` / `pdf_base64` when the form
        // has opted in via `pdf_settings.include_in_webhooks`. Fail-soft.
        return \App\Services\Pdf\WebhookPdfPayloadDecorator::decorate($data, $form);
    }

    private static function submissionPayment(Form $form, array $submissionData): ?\App\Models\Payments\FormPayment
    {
        $submissionId = $submissionData['submission_id'] ?? null;
        if (!is_int($submissionId) && !(is_string($submissionId) && ctype_digit($submissionId))) {
            return null;
        }

        return \App\Models\Payments\FormPayment::query()
            ->where('form_id', $form->id)
            ->where('form_submission_id', (int) $submissionId)
            ->with('paidAttempt')
            ->first();
    }

    public function extractEventDataFromException(\Exception $e): array
    {
        $data = [
            'message' => trans('messages.integration.delivery_failed'),
            // The generic message above tells an owner nothing actionable -
            // a rejected sender address and an unreachable webhook look
            // identical. Keep the raw reason alongside it so the failure is
            // diagnosable from the events modal instead of only from the
            // server logs. Only users who pass `manageIntegrations` on the
            // form can read these events.
            'reason' => \Illuminate\Support\Str::limit($e->getMessage(), 500),
        ];

        if ($e instanceof RequestException) {
            $data['status'] = $e->response->status();
        }

        return $data;
    }

    /**
     * What the error log, and so Sentry, hears about a failed run.
     *
     * A transport quotes the URL it called, and a webhook's URL is its
     * credential: a Google Apps Script deployment reached Sentry whole in an
     * "Integration failed" line (FORMY-PHP-3H). The owner's own event keeps
     * the full reason ({@see extractEventDataFromException()}); this keeps the
     * host, the status and the start of the receiver's reply that the message
     * already quotes, but never the receiver's whole answer, which can echo
     * the respondent's.
     */
    protected function extractDiagnosticDataFromException(\Exception $e): array
    {
        $data = [
            'message' => \Illuminate\Support\Str::limit(AutomationDeliveryReporter::redactUrls($e->getMessage()), 500),
        ];

        if ($e instanceof RequestException) {
            $data['status'] = $e->response->status();
        }

        return $data;
    }

    /**
     * Used in FormIntegrationRequest to format integration
     */
    public static function formatData(array $data): array
    {
        return $data;
    }
}
