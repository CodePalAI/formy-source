<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Tymon\JWTAuth\Exceptions\JWTException;

class ImpersonationMiddleware
{
    public const ADMIN_LOG_PREFIX = '[admin_action] ';

    public const LOG_ROUTES = [
        // Writes that change the customer's form.
        'open.forms.store',
        'open.forms.update',
        'open.forms.duplicate',
        'open.forms.regenerate-link',

        // Reads that expose respondent answers. These are logged so that
        // docs/security/respondent-data-privacy.md can tell a respondent that
        // support reading their answers leaves a trace, not just support
        // editing the form around them.
        'forms.fetchSubmission',
        'open.forms.submissions.index',
        'open.forms.submissions.file',
        'open.forms.submissions.export',
        'open.forms.pdf-templates.download',
    ];

    /**
     * Routes whose request body is recorded alongside the log line.
     *
     * The read routes in LOG_ROUTES are deliberately absent: we record that
     * answers were read and which form they belong to, never the answers
     * themselves. Application logs are not a safe home for respondent data.
     */
    public const LOG_PAYLOAD_ROUTES = [
        'open.forms.store',
        'open.forms.update',
        'open.forms.duplicate',
        'open.forms.regenerate-link',
    ];

    public const ALLOWED_ROUTES = [
        'logout',

        // Forms
        'forms.ai.generate',
        'forms.ai.show',
        'forms.assets.show',
        'forms.show',
        'forms.answer',
        'forms.fetchSubmission',
        'forms.users.index',
        'open.forms.index-all',
        'open.forms.show',
        'open.forms.import',
        'open.forms.store',
        'open.forms.assets.upload',
        'open.forms.update',
        'open.forms.duplicate',
        'open.forms.regenerate-link',
        'open.forms.submissions.index',
        'open.forms.submissions.file',
        'open.forms.submissions.export',
        'open.providers',
        'open.forms.integrations.index',
        'open.forms.integrations.events',
        'open.forms.pdf-templates.index',
        'open.forms.pdf-templates.show',
        'open.forms.pdf-templates.download',
        'open.forms.pdf-templates.submission.signed-url',
        'open.forms.pdf-templates.preview.signed-url',
        'open.forms.pdf-templates.preview-signed',

        // Workspaces
        'open.workspaces.index',
        'open.workspaces.create',
        'open.workspaces.delete',
        'open.workspaces.save-custom-domains',
        'open.workspaces.databases.search',
        'open.workspaces.databases.show',
        'open.workspaces.form.stats',
        'open.workspaces.forms.index',
        'open.workspaces.users.index',

        'templates.index',
        'templates.create',
        'templates.update',
        'templates.show',

        'user.current',
        'local.temp',
        'vapor.signed-storage-url',
        'upload-file'
    ];

    /**
     * Handle an incoming request.
     *
     * @param  \Closure(\Illuminate\Http\Request): (\Illuminate\Http\Response|\Illuminate\Http\RedirectResponse)  $next
     * @return \Illuminate\Http\Response|\Illuminate\Http\RedirectResponse
     */
    public function handle(Request $request, Closure $next)
    {
        try {
            if (!Auth::guard('api')->check()) {
                return $next($request);
            }

            $payload = Auth::guard('api')->payload();

            // ImpersonationController mints 'admin_impersonating' for admins and
            // 'impersonating' for moderators. Both are impersonation. Reading only
            // the second one used to let every admin session skip this middleware
            // entirely, which silently exempted the most privileged impersonators
            // from the logging below.
            $isAdminImpersonation = (bool) $payload->get('admin_impersonating');
            $isImpersonating = $isAdminImpersonation || (bool) $payload->get('impersonating');

            if (!$isImpersonating) {
                return $next($request);
            }
        } catch (JWTException $e) {
            return $next($request);
        }

        $routeName = $request->route()->getName();

        // ALLOWED_ROUTES constrains moderators only, by design: an admin already
        // holds the equivalent powers directly through the admin API, so blocking
        // routes here would not remove any capability from them. What an admin
        // must not escape is the trace, which LOG_ROUTES below now applies to
        // both kinds of impersonation.
        if (!$isAdminImpersonation && !in_array($routeName, self::ALLOWED_ROUTES)) {
            return response([
                'message' => __('messages.middleware.unauthorized_impersonation'),
                'route' => $routeName,
                'impersonator' => $payload->get('impersonator_id'),
                'impersonated_account' => Auth::id(),
                'url' => $request->fullUrl(),
                'payload' => $request->all(),
            ], 403);
        }

        if (in_array($routeName, self::LOG_ROUTES)) {
            $context = [
                'route' => $routeName,
                'url' => $request->fullUrl(),
                'impersonated_account' => Auth::id(),
                'impersonator' => $payload->get('impersonator_id'),
                'impersonator_role' => $isAdminImpersonation ? 'admin' : 'moderator',
            ];

            if (in_array($routeName, self::LOG_PAYLOAD_ROUTES)) {
                $context['payload'] = $request->all();
            }

            Log::warning(self::ADMIN_LOG_PREFIX . 'Impersonator action', $context);
        }

        return $next($request);
    }
}
