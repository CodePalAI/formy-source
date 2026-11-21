<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Public homepage "צרו קשר" submission.
 * (name + phone + email + message + optional uploads) and adds two
 * additional optional fields (company, subject) for richer routing on
 * the sales side. Honeypot field `website` is silently rejected.
 *
 * A `callback` request is the short "call me back" form on the pricing
 * surfaces: only name and phone are required, and it carries no message or
 * files. `source`/`source_cta` are the stable snake_case refs of the surface
 * and button that opened it, so sales can tell the entry points apart.
 */
class SalesContactRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        $maxAttachments = (int) config('formy.sales.max_attachments', 5);
        $maxAttachmentKb = (int) config('formy.sales.max_attachment_kb', 10240);
        $allowedMimes = config('formy.sales.allowed_mime_types', []);
        $mimeRule = is_array($allowedMimes) && count($allowedMimes) > 0
            ? 'mimetypes:' . implode(',', $allowedMimes)
            : 'file';

        $isCallback = $this->input('request_type') === 'callback';

        return [
            'request_id' => ['sometimes', 'required', 'uuid'],
            'request_type' => ['nullable', 'string', 'in:brief,callback'],
            'source' => ['nullable', 'string', 'regex:/^[a-z0-9_]{1,64}$/D'],
            'source_cta' => ['nullable', 'string', 'regex:/^[a-z0-9_]{1,64}$/D'],
            'name' => ['required', 'string', 'max:120'],
            'email' => [$isCallback ? 'nullable' : 'required', 'email:rfc', 'max:190'],
            'phone' => ['required', 'string', 'max:40'],
            'company' => ['nullable', 'string', 'max:120'],
            'subject' => ['nullable', 'string', 'max:160'],
            'message' => [$isCallback ? 'nullable' : 'required', 'string', 'min:5', 'max:5000'],
            'acquisition' => ['nullable', 'array'],
            'attachments' => [$isCallback ? 'prohibited' : 'nullable', 'array', 'max:' . $maxAttachments],
            'attachments.*' => ['file', 'max:' . $maxAttachmentKb, $mimeRule],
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
