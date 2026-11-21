<?php

namespace App\Http\Requests;

use App\Service\AI\Guest\GuestAiDocument;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * One guest upload. The cheap checks only - size, extension and the consent
 * the guest gave; the file's real type and its pages, the guest's limits and
 * the CAPTCHA are GuestAiConversions' to check, cheapest first.
 */
class GuestAiGenerateRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'file' => ['required', 'file', 'max:' . max(1, (int) config('formy.guest_ai.max_kilobytes', 5120)), 'mimes:pdf,jpg,jpeg,png'],
            'consent' => ['accepted'],
            'consent_version' => ['required', 'string', Rule::in([(string) config('formy.guest_ai.consent_version')])],
            'g-recaptcha-response' => ['required', 'string', 'max:4096'],
        ];
    }

    public function messages(): array
    {
        return [
            'file.mimes' => trans('messages.guest_ai.type'),
            'consent_version.in' => trans('messages.guest_ai.consent_outdated'),
            'g-recaptcha-response.required' => trans('messages.guest_ai.captcha'),
        ];
    }

    /**
     * @return list<string>
     */
    public static function acceptedMimeTypes(): array
    {
        return GuestAiDocument::MIMES;
    }
}
