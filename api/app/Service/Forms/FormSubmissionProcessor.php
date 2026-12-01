<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Open\MentionParser;
use App\Service\Payments\PaymentBlock;
use App\Services\Pdf\ThankYouPagePdfPayload;

class FormSubmissionProcessor
{
    /**
     * Determines if a form submission should be processed synchronously
     */
    public function shouldProcessSynchronously(Form $form): bool
    {
        // If editable submissions is enabled, always process synchronously
        if ($form->editable_submissions || $form->enable_partial_submissions || !empty($form->database_fields_update)) {
            return true;
        }

        // A response that owes a payment has to exist before the answer
        // returns: the payer's next step is the payment page it opens.
        if (PaymentBlock::formHasBlock($form)) {
            return true;
        }

        // The thank-you page's PDF link names the stored response, so the
        // response has to exist before the answer returns. Only the store
        // runs in the request: the render, notifications and integrations
        // stay queued.
        if (ThankYouPagePdfPayload::isOffered($form)) {
            return true;
        }

        // If no redirect URL, no need to process synchronously
        if (!$form->redirect_url && !$this->hasConditionalRedirect($form)) {
            return false;
        }

        // Check if any UUID/auto-increment fields are used in redirect URL
        foreach ($form->properties as $field) {
            if ($this->isGeneratedField($field) && $this->isFieldUsedInRedirectUrl($form, $field['id'])) {
                return true;
            }
        }

        return false;
    }

    /**
     * Does any conditional ending redirect?
     */
    private function hasConditionalRedirect(Form $form): bool
    {
        foreach ((array) $form->ending_rules as $rule) {
            if (is_array($rule) && !empty($rule['redirect_url'])) {
                return true;
            }
        }

        return false;
    }

    /**
     * Checks if a field is a generated field (UUID or auto-increment)
     */
    private function isGeneratedField(array $field): bool
    {
        return $field['type'] === 'text' &&
            (
                (isset($field['generates_uuid']) && $field['generates_uuid']) ||
                (isset($field['generates_auto_increment_id']) && $field['generates_auto_increment_id'])
            );
    }

    /**
     * Checks if a field ID is used in the form's redirect URL
     *
     * Conditional endings carry their own URLs, and one of them using a
     * generated id is the same problem as the default doing so: the job has to
     * run before the value exists to put in the link. Which rule will win is
     * not known until the answer arrives, so any of them mentioning the field
     * is enough to force the synchronous path.
     */
    private function isFieldUsedInRedirectUrl(Form $form, string $fieldId): bool
    {
        $urls = [(string) $form->redirect_url];

        foreach ((array) $form->ending_rules as $rule) {
            if (is_array($rule) && is_string($rule['redirect_url'] ?? null)) {
                $urls[] = $rule['redirect_url'];
            }
        }

        foreach ($urls as $url) {
            if ($url !== '' && str_contains($url, $fieldId)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Get the redirect data for a form submission
     */
    public function getRedirectData(Form $form, array $submissionData): array
    {
        // Endings and redirect mentions read the response the owner gets:
        // without the answers the respondent's own path hid or skipped, and
        // with the totals of the answers kept.
        ['excluded' => $excluded, 'computed' => $computed] = LogicHiddenAnswers::resolve($form, $submissionData);
        $submissionData = array_diff_key($submissionData, $excluded);

        $formattedData = collect($submissionData)->map(function ($value, $key) {
            return ['id' => $key, 'value' => $value];
        })->values()->all();

        $ending = FormEndingResolver::resolve($form, $submissionData, $computed);

        // A conditional message replaces the thank-you copy and nothing else,
        // so the respondent still gets this form's success style, its re-fill
        // button and its PDF link. Only the words change.
        if ($ending && $ending['action'] === FormEndingResolver::ACTION_MESSAGE) {
            return [
                'redirect' => false,
                'submitted_text' => $ending['submitted_text'],
            ];
        }

        $rawRedirectUrl = $ending['redirect_url'] ?? $form->redirect_url;

        $redirectUrl = ($rawRedirectUrl)
            ? (new MentionParser($rawRedirectUrl, $formattedData))->urlFriendlyOutput()->parseAsText()
            : null;

        if ($redirectUrl && !self::isSafeRedirectUrl($redirectUrl)) {
            $redirectUrl = null;
        }

        return $form->hasFeature('redirect_url') && $redirectUrl ? [
            'redirect' => true,
            'redirect_url' => $redirectUrl,
        ] : [
            'redirect' => false,
        ];
    }

    /**
     * Whether a resolved redirect URL is safe to hand to the client.
     *
     * `FILTER_VALIDATE_URL` is not a security control: it accepts
     * `javascript://%0aalert(1)` and `data://text/html;base64,...`, both of
     * which execute in the origin when assigned to `window.location.href`.
     * Because the redirect target is form-owner controlled and the resulting
     * page is served on the shared app origin (and re-broadcast to embedding
     * sites by the widget SDK), only http(s) is permitted.
     */
    public static function isSafeRedirectUrl(string $url): bool
    {
        // Reject control characters, which can be used to smuggle a newline
        // past a scheme check (e.g. "java\nscript:") or split headers.
        if (preg_match('/[\x00-\x1F\x7F]/', $url)) {
            return false;
        }

        $scheme = parse_url($url, PHP_URL_SCHEME);

        if (!is_string($scheme) || !in_array(strtolower($scheme), ['http', 'https'], true)) {
            return false;
        }

        return filter_var($url, FILTER_VALIDATE_URL) !== false;
    }
}
