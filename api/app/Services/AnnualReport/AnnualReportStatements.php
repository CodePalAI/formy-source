<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

/**
 * The exact wording people agree to in this mode, versioned and hashed on the
 * server.
 *
 * The representative's attestation (2.2.2) and the signer's read confirmation
 * (2.3.3) are statements, not interface labels: the client renders the text it
 * receives from here verbatim, and the evidence records the SHA-256 of that
 * exact text. Changing a sentence means a new version, so an old record keeps
 * describing what was actually shown.
 */
final class AnnualReportStatements
{
    public const ATTESTATION_VERSION = 'annual-report-attestation-v1';
    public const READ_VERSION = 'annual-report-read-v1';

    /** The statements are legal text in Hebrew, whatever the interface language. */
    private const LOCALE = 'he';

    /**
     * @return array{version:string,identification:array{in_person:string,prior_acquaintance:string},contact_ownership:string,sms_consent:string}
     */
    public function attestation(): array
    {
        return [
            'version' => self::ATTESTATION_VERSION,
            'identification' => [
                'in_person' => $this->text('statements.identification_in_person'),
                'prior_acquaintance' => $this->text('statements.identification_prior_acquaintance'),
            ],
            'contact_ownership' => $this->text('statements.contact_ownership'),
            'sms_consent' => $this->text('statements.sms_consent'),
        ];
    }

    /**
     * What the representative agreed to, as one text, and its digest: the
     * chosen identification statement, the contact-ownership statement and,
     * when given, the SMS consent — in that order, one per line.
     *
     * @return array{text:string,sha256:string}
     */
    public function attestationAgreed(string $identification, bool $smsConsent): array
    {
        $statements = $this->attestation();
        $lines = [
            $statements['identification'][$identification] ?? '',
            $statements['contact_ownership'],
        ];
        if ($smsConsent) {
            $lines[] = $statements['sms_consent'];
        }
        $text = implode("\n", $lines);

        return ['text' => $text, 'sha256' => hash('sha256', $text)];
    }

    /**
     * @return array{version:string,text:string,sha256:string}
     */
    public function readConfirmation(): array
    {
        $text = $this->text('statements.read_confirmation');

        return [
            'version' => self::READ_VERSION,
            'text' => $text,
            'sha256' => hash('sha256', $text),
        ];
    }

    private function text(string $key): string
    {
        return (string) trans('annual_report.' . $key, [], self::LOCALE);
    }
}
