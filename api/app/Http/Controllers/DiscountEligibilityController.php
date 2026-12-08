<?php

namespace App\Http\Controllers;

use App\Exceptions\Billing\DiscountRequestRefused;
use App\Exceptions\UploadSecurityException;
use App\Http\Requests\Subscriptions\StoreDiscountEligibilityRequest;
use App\Service\Billing\DiscountEligibility;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The signed-in user's own nonprofit / student discount request: read its
 * status, send one (with the proof), or take back one that is still open.
 *
 * Everything that decides eligibility lives in {@see DiscountEligibility};
 * this only translates its answers into responses.
 */
class DiscountEligibilityController extends Controller
{
    public function __construct(private readonly DiscountEligibility $eligibility)
    {
    }

    public function show(Request $request): JsonResponse
    {
        if (! $this->eligibility->isOffered()) {
            return $this->unavailable();
        }

        return $this->success([
            'eligibility' => $this->eligibility->statusFor($request->user()),
        ]);
    }

    public function store(StoreDiscountEligibilityRequest $request): JsonResponse
    {
        $user = $request->user();

        try {
            $this->eligibility->submit($user, $request->payload(), $request->file('proof'));
        } catch (DiscountRequestRefused $refusal) {
            return $this->error(['message' => $refusal->userMessage()], $refusal->status);
        } catch (UploadSecurityException) {
            $message = trans('messages.discount_request.validation.proof_type');

            return response()->json([
                'message' => $message,
                'errors' => ['proof' => [$message]],
            ], 422);
        }

        return response()->json([
            'type' => 'success',
            'message' => trans('messages.discount_request.submitted'),
            'eligibility' => $this->eligibility->statusFor($user),
        ], 201);
    }

    public function destroy(Request $request): JsonResponse
    {
        try {
            $this->eligibility->withdraw($request->user());
        } catch (DiscountRequestRefused $refusal) {
            return $this->error(['message' => $refusal->userMessage()], $refusal->status);
        }

        return $this->success([
            'message' => trans('messages.discount_request.withdrawn'),
            'eligibility' => $this->eligibility->statusFor($request->user()),
        ]);
    }

    private function unavailable(): JsonResponse
    {
        return $this->error(['message' => trans('messages.discount_request.unavailable')], 404);
    }
}
