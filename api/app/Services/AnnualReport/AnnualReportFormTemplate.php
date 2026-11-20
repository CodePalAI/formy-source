<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Models\Forms\Form;
use RuntimeException;

/**
 * The Hebrew "דוח שנתי" template every annual report is created from.
 *
 * One drawn-signature field ("חתימת הנישום") that the representative places
 * on the report's signature page, the classic layout the original-PDF
 * pipeline requires, the completion certificate on (it carries the signing
 * path), at most one response, no editing afterwards, never indexed, and the
 * identity requirement switched on as a second line behind the mode's own
 * gate. The texts are in resources/lang/he/annual_report.php.
 *
 * Deliberately not a public gallery template during the dark launch: the
 * in-app template picker lists unlisted templates too, and customers must not
 * meet this mode before it opens.
 */
final class AnnualReportFormTemplate
{
    public const VERSION = 'annual-report-template-v1';

    public const SIGNATURE_FIELD_ID = 'annual_report_signature';

    /**
     * The signed PDF always carries its certificate and is offered on the
     * final screen. The copies to the signer and to the representative (2.4.2,
     * 2.4.3) are not left to the form's email integrations, which an owner can
     * switch off: DeliverAnnualReportCopiesJob sends both, every time.
     */
    public const PDF_SETTINGS = [
        'enabled' => true,
        'include_signature_certificate' => true,
        'show_on_thank_you' => true,
    ];

    /**
     * The native form definition input (FormDefinitionOperations::create).
     *
     * @return array<string,mixed>
     */
    public static function definition(string $title): array
    {
        return [
            'title' => $title,
            'visibility' => 'draft',
            'language' => 'he',
            'layout_rtl' => true,
            'theme' => 'default',
            'presentation_style' => 'classic',
            'width' => 'centered',
            'size' => 'md',
            'border_radius' => 'small',
            'dark_mode' => 'light',
            'color' => '#3B82F6',
            'uppercase_labels' => false,
            'no_branding' => false,
            'transparent_background' => false,
            'submit_button_text' => trans('annual_report.form.submit', [], 'he'),
            'submitted_text' => '<p>' . e(trans('annual_report.form.submitted', [], 'he')) . '</p>',
            're_fillable' => false,
            'editable_submissions' => false,
            'max_submissions_count' => 1,
            'max_submissions_reached_text' => trans('annual_report.form.closed', [], 'he'),
            'closed_text' => trans('annual_report.form.closed', [], 'he'),
            'can_be_indexed' => false,
            'require_signer_identity_verification' => true,
            'signing_evidence_profile' => 'standard',
            'pdf_settings' => self::PDF_SETTINGS,
            'properties' => [
                [
                    'id' => self::SIGNATURE_FIELD_ID,
                    'type' => 'signature',
                    'name' => trans('annual_report.form.signature_label', [], 'he'),
                    'help' => trans('annual_report.form.signature_help', [], 'he'),
                    'required' => true,
                    'hidden' => false,
                ],
            ],
        ];
    }

    /**
     * The form's signature field. A form that lost it is not an annual report
     * any more, and nothing is signed against it.
     *
     * @return array<string,mixed>
     */
    public static function signatureField(Form $form): array
    {
        foreach ($form->properties ?? [] as $field) {
            if (is_array($field) && ($field['type'] ?? null) === 'signature' && ! ($field['hidden'] ?? false)) {
                return $field;
            }
        }

        throw new RuntimeException('The annual report form has no signature field.');
    }
}
