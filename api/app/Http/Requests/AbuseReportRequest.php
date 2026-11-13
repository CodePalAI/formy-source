<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Public "report offensive content" submission (linked from every public
 * form footer via /report-content and from the site footer via
 * /report-abuse). Captures the reported form, a reason, free-text details
 * and an optional reporter email for follow-up. Honeypot field `website`
 * is silently rejected.
 */
class AbuseReportRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'reason' => ['required', 'string', 'max:120'],
            'reported_url' => ['required', 'string', 'max:300'],
            'details' => ['required', 'string', 'min:10', 'max:5000'],
            'reporter_email' => ['nullable', 'email:rfc', 'max:190'],
            // Honeypot — must remain empty.
            'website' => ['nullable', 'string', 'size:0'],
        ];
    }

    public function messages(): array
    {
        return [
            'website.size' => trans('messages.form.honeypot'),
        ];
    }
}
