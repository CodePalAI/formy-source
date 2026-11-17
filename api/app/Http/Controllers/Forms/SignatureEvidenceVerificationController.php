<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\FormSubmission;
use App\Services\Signature\SignatureEvidenceVerifier;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Public, unauthenticated endpoint that re-verifies a signed submission's
 * evidence from the reference printed on its completion certificate.
 *
 * The submission's UUID `public_id` acts as an unguessable capability. The response confirms document
 * integrity + audit-trail validity and reports the presence of consent +
 * verified identity, without exposing the signer's raw IP / user-agent.
 */
class SignatureEvidenceVerificationController extends Controller
{
    public function verify(Request $request)
    {
        $data = $request->validate([
            'reference' => ['required', 'string', 'max:128'],
            'pdf_sha256' => ['sometimes', 'string', 'regex:/\A[0-9a-fA-F]{64}\z/'],
        ]);

        $submission = $this->resolveSubmission(trim($data['reference']));

        if ($submission === null) {
            return $this->error([
                'message' => trans('messages.signature_verification.not_found'),
                'found' => false,
            ], 404);
        }

        return $this->success([
            'verification' => SignatureEvidenceVerifier::verify($submission, $data['pdf_sha256'] ?? null),
        ]);
    }

    private function resolveSubmission(string $reference): ?FormSubmission
    {
        if (! Str::isUuid($reference)) {
            return null;
        }

        return FormSubmission::with('form')->where('public_id', $reference)->first();
    }
}
