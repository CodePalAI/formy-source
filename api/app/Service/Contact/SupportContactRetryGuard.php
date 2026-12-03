<?php

namespace App\Service\Contact;

use Illuminate\Foundation\Http\FormRequest;

class SupportContactRetryGuard extends ContactRetryGuard
{
    protected string $channel = 'support';

    protected function fingerprint(FormRequest $request, string $secret): string
    {
        $contact = [];
        foreach (['name', 'email', 'topic', 'message', 'page'] as $field) {
            $contact[$field] = trim((string) $request->input($field, ''));
        }

        return hash_hmac('sha256', json_encode($contact, JSON_THROW_ON_ERROR), $secret);
    }
}
