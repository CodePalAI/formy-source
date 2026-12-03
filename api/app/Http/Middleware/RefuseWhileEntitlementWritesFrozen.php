<?php

namespace App\Http\Middleware;

use App\Service\Plans\NativeEntitlementFreeze;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * On the routes that change billing or entitlements: while a re-seal holds
 * the entitlement write freeze, answer 503 `billing_updating` with
 * Retry-After before the controller starts anything it could not undo, such
 * as a Paddle call. The gateway (NativeEntitlementChanges) refuses the write
 * itself either way; this keeps the refusal ahead of the side effects.
 *
 * The request runs inside the writer fence (NativeEntitlementFreeze::
 * whileWritable()), so a freeze taken while it runs waits for it to finish
 * rather than letting its Paddle call land after the freeze.
 */
final class RefuseWhileEntitlementWritesFrozen
{
    public function __construct(private readonly NativeEntitlementFreeze $freeze)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        return $this->freeze->whileWritable(fn () => $next($request));
    }
}
