<?php

namespace App\Integrations\Handlers;

use App\Models\Forms\Form;
use App\Open\MentionParser;
use App\Service\Forms\FormSubmissionFormatter;
use App\Service\Forms\SubmissionUrlService;
use Illuminate\Support\Arr;

class DiscordIntegration extends AbstractIntegrationHandler
{
    public static function getValidationRules(?Form $form): array
    {
        return [
            'discord_webhook_url' => 'required|url|starts_with:https://discord.com/api/webhooks',
            'include_submission_data' => 'boolean',
            'include_hidden_fields_submission_data' => ['nullable', 'boolean'],
            'link_open_form' => 'boolean',
            'link_edit_form' => 'boolean',
            'views_submissions_count' => 'boolean',
            'link_edit_submission' => 'boolean'
        ];
    }

    protected function getWebhookUrl(): ?string
    {
        return $this->integrationData->discord_webhook_url;
    }

    protected function shouldRun(): bool
    {
        return !is_null($this->getWebhookUrl()) && $this->form->hasFeature('pro_integrations') && parent::shouldRun();
    }

    protected function getWebhookData(): array
    {
        $settings = (array) $this->integrationData ?? [];

        $externalLinks = [];
        if (Arr::get($settings, 'link_open_form', true)) {
            $externalLinks[] = '[**🔗 ' . trans('messages.integrations.open_form') . '**](' . $this->form->share_url . ')';
        }
        if (Arr::get($settings, 'link_edit_form', true)) {
            $editFormURL = front_url('forms/' . $this->form->slug . '/show');
            $externalLinks[] = '[**✍️ ' . trans('messages.integrations.edit_form') . '**](' . $editFormURL . ')';
        }
        if (Arr::get($settings, 'link_edit_submission', true) && $this->form->editable_submissions
            && ($editUrl = SubmissionUrlService::respondentEditUrl($this->form, $this->submissionData['submission_id'] ?? null)) !== null) {
            $externalLinks[] = '[**✍️ ' . $this->form->editable_submissions_button_text . '**](' . $editUrl . ')';
        }

        $color = hexdec(str_replace('#', '', $this->form->color));
        $blocks = [];
        if (Arr::get($settings, 'include_submission_data', true)) {
            $formatter = (new FormSubmissionFormatter($this->form, $this->submissionData))->outputStringsOnly()->useSignedUrlForFiles()->isolateRtlUnsafeValues();
            if (Arr::get($settings, 'include_hidden_fields_submission_data', false)) {
                $formatter->showHiddenFields();
            }
            $formattedData = $this->escapeFormattedDataForDiscord(self::htmlAnswersAsText($formatter->getFieldsWithValue()));

            $submissionString = '';
            foreach ($formattedData as $field) {
                $tmpVal = is_array($field['value']) ? implode(',', $field['value']) : $field['value'];
                $submissionString .= '**' . ucfirst($field['name']) . '**: ' . $tmpVal . "\n";
            }
            $blocks[] = [
                'type' => 'rich',
                'color' => $color,
                'description' => $submissionString,
            ];
        }

        if (Arr::get($settings, 'views_submissions_count', true)) {
            $countString = '**👀 ' . trans('messages.integrations.discord.views_label') . '**: ' . (string) $this->form->views_count . " \n";
            $countString .= '**🖊️ ' . trans('messages.integrations.discord.submissions_label') . '**: ' . (string) $this->form->submissions_count;
            $blocks[] = [
                'type' => 'rich',
                'color' => $color,
                'description' => $countString,
            ];
        }

        if (count($externalLinks) > 0) {
            $blocks[] = [
                'type' => 'rich',
                'color' => $color,
                'description' => implode(' - ', $externalLinks),
            ];
        }

        $formattedData = $this->escapeFormattedDataForDiscord(self::htmlAnswersAsText(
            (new FormSubmissionFormatter($this->form, $this->submissionData))->outputStringsOnly()->useSignedUrlForFiles()->showHiddenFields()->isolateRtlUnsafeValues()->getFieldsWithValue()
        ));
        $message = Arr::get($settings, 'message', trans('messages.notifications.new_submission'));
        return [
            // Text, not HTML: a multi-line message is stored as `<div>` blocks.
            'content' => (new MentionParser($message, $formattedData))->parseAsText(),
            'tts' => false,
            'username' => config('app.name'),
            'avatar_url' => asset('img/logo.png'),
            'embeds' => $blocks,
        ];
    }

    private function escapeFormattedDataForDiscord(array $fields): array
    {
        return array_map(function (array $field) {
            $field['value'] = is_array($field['value'] ?? null)
                ? array_map([$this, 'escapeDiscordMarkdownText'], $field['value'])
                : $this->escapeDiscordMarkdownText((string) ($field['value'] ?? ''));

            return $field;
        }, $fields);
    }

    private function escapeDiscordMarkdownText(string $text): string
    {
        $text = str_replace('\\', '\\\\', $text);
        $text = preg_replace('/([*_~`>|\\[\\]()])/u', '\\\\$1', $text);

        return str_replace('@', "@\u{200B}", $text);
    }
}
