<?php

namespace App\Service\Journey;

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Privacy\FormPrivacyPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Throwable;

class JourneyFormProof
{
    public static function permitted(?Form $form): bool
    {
        return $form && !$form->trashed() && !FormPrivacyPolicy::isProtected($form) && !$form->has_password;
    }

    public function mint(?Form $form, string $surface, Request $request): ?string
    {
        // This optional enrichment must never make a successful product read fail.
        try {
            if (!config('journey.enabled') || !self::permitted($form)) {
                return null;
            }
            $user = app(JourneyActor::class)->resolve($request);
            if ($surface === 'authoring') {
                if (!$user || !$user->ownsForm($form) || !Gate::forUser($user)->allows('view', $form)) {
                    return null;
                }
            } elseif (!config('journey.public_enabled') || !in_array($surface, ['public', 'signing'], true)) {
                return null;
            }
            $payload = rtrim(strtr(base64_encode(json_encode([
                'v' => 1, 'f' => $form->id, 's' => $surface,
                'r' => $form->journey_context_version,
                'u' => $surface === 'authoring' ? $user->id : null,
                'e' => now()->addMinutes(30)->timestamp,
            ], JSON_THROW_ON_ERROR)), '+/', '-_'), '=');

            return $payload . '.' . hash_hmac('sha256', 'journey-form-v1:' . $payload, config('app.key'));
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * @param  int|null  $admittedFormId  the form the caller has already admitted for this
     *                                    page: the existing visit's, or the one this tab already
     *                                    visited (JourneyCollector::admittedInTab)
     */
    public function verify(?string $proof, string $surface, ?User $user, ?string $ability = null, ?int $admittedFormId = null): Form
    {
        $payload = $this->payload($proof);
        abort_unless(($payload['s'] ?? null) === $surface, 422);
        // Expiry gates entry to a form, not what follows an admitted entry:
        // heartbeats for its visit, or the next visit from the same page after
        // the visitor was idle. Current privacy and access are still checked
        // on every one below.
        abort_unless(($payload['e'] ?? 0) >= now()->timestamp
            || ($admittedFormId !== null && ($payload['f'] ?? null) === $admittedFormId), 422);
        $form = Form::find($payload['f'] ?? null);
        abort_unless(self::permitted($form), 422);
        abort_unless(($payload['r'] ?? null) === $form->journey_context_version, 422);
        if ($surface === 'authoring') {
            abort_unless($user && ($payload['u'] ?? null) === $user->id
                && $user->ownsForm($form) && Gate::forUser($user)->allows($ability ?? 'view', $form), 422);
        } else {
            abort_unless(config('journey.public_enabled'), 422);
            if ($surface === 'public') {
                abort_unless(in_array($form->visibility, ['public', 'closed'], true), 422);
            }
        }

        return $form;
    }

    /** Authenticates only the signed identity; current eligibility still requires verify(). */
    public function targetId(string $proof): int
    {
        $payload = $this->payload($proof);
        abort_unless(is_int($payload['f'] ?? null) && $payload['f'] > 0, 422);

        return $payload['f'];
    }

    /**
     * The form, surface and form version the signature vouches for. Like
     * targetId(), this is not eligibility: that still requires verify().
     *
     * @return array{form_id: int, surface: string, form_version: ?string}
     */
    public function signedClaims(string $proof): array
    {
        $payload = $this->payload($proof);
        abort_unless(is_int($payload['f'] ?? null) && $payload['f'] > 0 && is_string($payload['s'] ?? null), 422);

        return ['form_id' => $payload['f'], 'surface' => $payload['s'], 'form_version' => $payload['r'] ?? null];
    }

    private function payload(?string $proof): array
    {
        abort_unless(is_string($proof) && preg_match('/^([A-Za-z0-9_-]+)\.([a-f0-9]{64})$/D', $proof, $parts), 422);
        abort_unless(hash_equals(hash_hmac('sha256', 'journey-form-v1:' . $parts[1], config('app.key')), $parts[2]), 422);
        $payload = json_decode(base64_decode(strtr($parts[1], '-_', '+/'), true), true);
        abort_unless(is_array($payload) && ($payload['v'] ?? null) === 1, 422);

        return $payload;
    }
}
