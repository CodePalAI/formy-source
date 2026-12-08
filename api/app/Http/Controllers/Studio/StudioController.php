<?php

namespace App\Http\Controllers\Studio;

use App\Http\Controllers\Controller;
use App\Http\Middleware\EnsureDocumentStudioAccess;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\Engine\StudioStartingException;
use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/**
 * Shared plumbing for the studio controllers. Access itself is decided once,
 * by the `studio.access` middleware on the route group; this only resolves
 * the workspace-scoped records a route names, and 404s anything outside it
 * (including an id that is not a UUID, which PostgreSQL would otherwise
 * reject with a 500).
 */
abstract class StudioController extends Controller
{
    protected function user(Request $request): User
    {
        $user = EnsureDocumentStudioAccess::user($request);
        abort_if($user === null, 401);

        return $user;
    }

    /**
     * Counts one engine drawing against the person's minute: previews,
     * samples and reading a file's header share it; an answer from what was
     * kept costs none, so this is called only right before the engine is
     * asked. Over it: 429 in Hebrew, with Retry-After and no pages.
     *
     * @return Closure(): void
     */
    protected function drawingGuard(Request $request): Closure
    {
        $key = 'studio-template-drawings:' . $this->user($request)->id;
        $limit = max(1, (int) config('studio.templates.preview_draws_per_minute', 60));

        return static function () use ($key, $limit): void {
            if (RateLimiter::tooManyAttempts($key, $limit)) {
                $seconds = max(1, RateLimiter::availableIn($key));

                throw new HttpResponseException(response()->json([
                    'message' => trans('studio.template.preview_busy'),
                    'code' => 'too_many_drawings',
                    'pages' => [],
                ], 429, ['Retry-After' => (string) $seconds]));
            }
            RateLimiter::hit($key, 60);
        };
    }

    /**
     * Whether a failure is an answer of its own (an HTTP status, a validation
     * message, an access decision), said as it is rather than as unavailable.
     */
    protected static function answers(Throwable $exception): bool
    {
        return $exception instanceof HttpExceptionInterface
            || $exception instanceof HttpResponseException
            || $exception instanceof ValidationException
            || $exception instanceof AuthorizationException
            || $exception instanceof AuthenticationException
            || $exception instanceof ModelNotFoundException
            || $exception instanceof StudioStartingException;
    }

    /**
     * Runs what a route does; anything else that goes wrong on the way (the
     * storage, an answer of a shape not expected) is reported and said as
     * $message with a 503, never a 500.
     *
     * @template T
     *
     * @param  Closure(): T  $action
     * @return T
     */
    protected function orUnavailable(Closure $action, string $message): mixed
    {
        try {
            return $action();
        } catch (Throwable $exception) {
            if (self::answers($exception)) {
                throw $exception;
            }
            report($exception);

            throw new HttpException(503, $message, $exception);
        }
    }

    protected function document(Workspace $workspace, string $id): StudioDocument
    {
        abort_unless(Str::isUuid($id), 404, trans('studio.document.not_found'));

        $document = StudioDocument::forWorkspace($workspace)->find($id);
        abort_if($document === null, 404, trans('studio.document.not_found'));

        return $document;
    }

    protected function run(Workspace $workspace, string $id): StudioRun
    {
        abort_unless(Str::isUuid($id), 404, trans('studio.run.not_found'));

        $run = StudioRun::forWorkspace($workspace)->find($id);
        abort_if($run === null, 404, trans('studio.run.not_found'));

        return $run;
    }

    protected function item(StudioRun $run, string $id): StudioRunItem
    {
        abort_unless(Str::isUuid($id), 404, trans('studio.run.item_not_found'));

        $item = $run->items()->find($id);
        abort_if($item === null, 404, trans('studio.run.item_not_found'));

        return $item;
    }
}
