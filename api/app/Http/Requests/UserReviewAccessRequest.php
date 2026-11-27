<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UserReviewAccessRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'enabled' => ['required', 'boolean'],
            // Why it was opened. The admin panel asks for it when switching
            // on; it is kept on each workspace's grant and in the audit log.
            'note' => ['nullable', 'string', 'max:255'],
        ];
    }
}
