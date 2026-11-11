<?php

namespace App\Service\Sales;

use App\Service\Contact\ContactRetryGuard;
use App\Service\Marketing\MetaConversions;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Arr;
use RuntimeException;

class SalesContactRetryGuard extends ContactRetryGuard
{
    protected string $channel = 'sales';

    protected function fingerprint(FormRequest $request, string $secret): string
    {
        $contact = [];
        foreach (['request_type', 'source', 'source_cta', 'name', 'email', 'phone', 'company', 'subject', 'message'] as $field) {
            $contact[$field] = trim((string) $request->input($field, ''));
        }
        $attachments = [];
        foreach ((array) $request->file('attachments', []) as $upload) {
            $digest = hash_file('sha256', $upload->getPathname());
            if ($digest === false) {
                throw new RuntimeException('Cannot fingerprint sales attachment.');
            }
            $attachments[] = [
                'digest' => $digest,
                'name' => $upload->getClientOriginalName(),
                'mime' => $upload->getClientMimeType(),
                'size' => $upload->getSize(),
            ];
        }

        return hash_hmac('sha256', json_encode([
            'contact' => $contact,
            'attachments' => $attachments,
            'acquisition' => Arr::sortRecursive((array) $request->input('acquisition', [])),
            'marketing_consent' => $request->header(MetaConversions::MARKETING_CONSENT_HEADER) === 'granted',
            'referer' => $request->header('referer'),
            'fbp' => $request->input('acquisition.fbp') ?? $request->cookie('_fbp'),
            'fbc' => $request->input('acquisition.fbc') ?? $request->cookie('_fbc'),
        ], JSON_THROW_ON_ERROR), $secret);
    }

}
