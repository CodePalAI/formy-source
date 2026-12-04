<?php

namespace App\Service\Fireberry\Returns;

use App\Models\Fireberry\FireberryCredential;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Forms\FormSubmission;
use App\Models\Partners\PartnerConnection;
use App\Services\Messaging\PhoneNumber;

/**
 * Turns a completed fill link into the values that go back to the card.
 *
 * Only what the customer actually answered or corrected goes back: a known
 * field the form never asked (`hide`) and a value the sender locked are the
 * card's own already. Each value is shaped for Fireberry (a picklist option
 * by its value, a phone in the national form Israeli CRMs keep, a date as
 * YYYY-MM-DD). What happens to each one — filled, same or conflict — is
 * decided at write time against the card as it is then, never earlier.
 */
final class ReturnBuilder
{
    public function build(FillLink $link, FormSubmission $submission): ?FireberryReturn
    {
        $ref = (array) ($link->external_ref ?? []);

        if (($ref['partner'] ?? null) !== PartnerConnection::PARTNER_FIREBERRY || ! isset($ref['template_id'], $ref['record_id'])) {
            return null;
        }

        $template = FireberryTemplate::query()->find((int) $ref['template_id']);
        $connection = $template?->connection;

        if ($template === null || $connection === null) {
            return null;
        }

        $data = (array) $submission->data;
        $formFields = collect((array) ($link->form?->properties ?? []))->filter(fn ($f) => is_array($f) && isset($f['id']))
            ->keyBy(fn ($f) => (string) $f['id']);
        $targets = [
            'self' => ['target' => 'self', 'object_type' => (int) $template->object_type, 'record_id' => (string) $ref['record_id'], 'fields' => []],
        ];

        foreach ((array) ($template->mapping['entries'] ?? []) as $entry) {
            if (! is_array($entry) || ! isset($entry['field'], $entry['fb_field'])
                || ($entry['write_back'] ?? 'fill_empty') === 'never'
                || in_array($entry['status'] ?? 'ok', ['fireberry_field_missing', 'form_field_missing'], true)) {
                continue;
            }

            $fieldId = (string) $entry['field'];
            if (in_array($link->modeFor($fieldId), [FillLink::MODE_HIDE, FillLink::MODE_LOCK], true)) {
                continue;
            }

            $shaped = $this->shape($entry, $data[$fieldId] ?? null);
            if ($shaped === null) {
                continue;
            }

            $target = ($entry['target'] ?? 'self') === 'account' ? 'account' : 'self';
            if ($target === 'account') {
                if (! isset($ref['account_id'])) {
                    continue;
                }
                $targets['account'] ??= ['target' => 'account', 'object_type' => 1, 'record_id' => (string) $ref['account_id'], 'fields' => []];
            }

            $targets[$target]['fields'][] = [
                'fb_field' => (string) $entry['fb_field'],
                'fb_type' => (string) ($entry['fb_type'] ?? 'text'),
                'label' => (string) ($entry['fb_label'] ?? ($formFields->get($fieldId)['name'] ?? $entry['fb_field'])),
                'form_field' => $fieldId,
                'value' => $shaped['value'],
                'display' => $shaped['display'],
                'action' => 'pending',
            ];
        }

        // A test (a send to oneself, a QR before the trial) shows what would
        // land in the card, and never writes to a customer's card.
        $preview = (bool) $link->is_test;

        $return = FireberryReturn::query()->updateOrCreate(
            ['fill_link_id' => $link->id],
            [
                'partner_connection_id' => $connection->id,
                'object_type' => (int) $template->object_type,
                'record_id' => (string) $ref['record_id'],
                'targets' => array_values($targets),
                'status' => $preview ? FireberryReturn::STATUS_PREVIEW : FireberryReturn::STATUS_PENDING,
                'file_status' => ! $preview && config('pdf.enabled', false) ? 'pending' : 'skipped',
                'note_status' => $preview ? 'skipped' : 'pending',
            ],
        );

        $credential = FireberryCredential::query()->where('partner_connection_id', $connection->id)->first();
        if (! $preview && $credential?->isUsable() && FireberryWriteBack::sentByManager($link)) {
            \App\Jobs\Fireberry\FireberryWriteBackJob::dispatch($return->id)->afterCommit();
        }

        return $return;
    }

    /** @return array{value: string|int|float, display: string}|null */
    private function shape(array $entry, mixed $answer): ?array
    {
        if ($answer === null || $answer === '' || $answer === [] || is_array($answer) && ! array_is_list($answer)) {
            return null;
        }

        $type = (string) ($entry['fb_type'] ?? 'text');

        if (($entry['transform']['kind'] ?? null) === 'checkbox_to_option') {
            if (! filter_var($answer, FILTER_VALIDATE_BOOLEAN)) {
                return null;
            }
            $label = (string) ($entry['transform']['when_true'] ?? '');

            return $this->option($entry, $label);
        }

        if ($type === 'picklist') {
            return $this->option($entry, is_array($answer) ? (string) ($answer[0] ?? '') : (string) $answer);
        }

        if (is_array($answer)) {
            $answer = implode(', ', array_map('strval', $answer));
        }

        $text = trim((string) $answer);

        return match ($type) {
            'telephone' => $this->phone($text),
            'number' => is_numeric($text) ? ['value' => $text + 0, 'display' => $text] : null,
            'date', 'dateTime' => preg_match('/^\d{4}-\d{2}-\d{2}/', $text) === 1
                ? ['value' => substr($text, 0, 10), 'display' => implode('.', array_reverse(explode('-', substr($text, 0, 10))))]
                : null,
            default => $text === '' ? null : ['value' => mb_substr($text, 0, 3900), 'display' => mb_substr($text, 0, 200)],
        };
    }

    private function option(array $entry, string $label): ?array
    {
        $label = trim($label);

        foreach ((array) ($entry['fb_options'] ?? []) as $option) {
            if (trim((string) ($option['label'] ?? '')) === $label && isset($option['value'])) {
                return ['value' => is_numeric($option['value']) ? (int) $option['value'] : $option['value'], 'display' => $label];
            }
        }

        // Not checked against the organization's picklist yet: nothing safe to write.
        return null;
    }

    private function phone(string $text): ?array
    {
        $phone = PhoneNumber::parse($text);

        if ($phone === null) {
            if ($text === '') {
                return null;
            }
            // Not a number libphonenumber recognises, but still an Israeli
            // one written internationally: keep the national form CRMs use.
            $digits = preg_replace('/[^\d+]/', '', $text) ?? $text;
            $national = str_starts_with($digits, '+972') ? '0' . substr($digits, 4) : $text;

            return ['value' => $national, 'display' => $national];
        }

        $national = str_starts_with($phone->e164, '+972') ? '0' . substr($phone->e164, 4) : $phone->e164;

        return ['value' => $national, 'display' => $national];
    }
}
