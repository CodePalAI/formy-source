<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Auth\FireberrySessionIssuer;
use App\Service\Fireberry\FireberryStateBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Everything a component needs to draw itself after sign-in, in one call.
 */
class FireberryStateController extends Controller
{
    public function show(Request $request, FireberryStateBuilder $builder): JsonResponse
    {
        /** @var FireberryIdentity $identity */
        $identity = $request->attributes->get('fireberry_identity');
        /** @var PartnerConnection $connection */
        $connection = $request->attributes->get('fireberry_connection');

        return response()->json(array_merge(
            ['identity' => FireberrySessionIssuer::identitySummary($identity)],
            $builder->build($connection, $identity),
        ))->header('Cache-Control', 'no-store');
    }
}
