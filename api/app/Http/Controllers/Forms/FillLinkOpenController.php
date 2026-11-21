<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Service\Forms\FillLinks\FillLinkService;
use Illuminate\Http\JsonResponse;

/**
 * The recipient's end of a personal fill link. Public: the token is the
 * credential, and it travels in the path of a POST so the answers it unlocks
 * never sit in a query string or a GET log line.
 *
 * Returns the form's slug and, while the link is live, the values the form
 * opens with and each field's mode; the client then loads the form through
 * the ordinary public path, as bulk invites do, so every public-form rule
 * (closing dates, passwords, quotas) applies unchanged.
 */
class FillLinkOpenController extends Controller
{
    public function __invoke(string $token): JsonResponse
    {
        $payload = FillLinkService::make()->open($token);

        // One answer for "no such link": an unauthenticated caller learns
        // nothing about which guesses hit.
        if ($payload === null) {
            return response()->json(['message' => trans('messages.fill_link.not_found'), 'code' => 'fill_link.not_found'], 404)
                ->header('Cache-Control', 'no-store');
        }

        return response()->json($payload)
            ->header('Cache-Control', 'no-store')
            ->header('Referrer-Policy', 'no-referrer');
    }
}
