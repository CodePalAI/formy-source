<?php

namespace App\Exceptions;

use App\Http\Middleware\AcceptsJsonMiddleware;
use App\Http\Middleware\Mcp\McpArtifactHttpBoundary;
use App\Service\Mcp\Http\McpExceptionBoundary;
use App\Service\Mcp\Http\McpLogEvent;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Http\McpSafeHttpException;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Exceptions\Handler as ExceptionHandler;
use Illuminate\Http\Exceptions\PostTooLargeException;
use Illuminate\Routing\Exceptions\InvalidSignatureException;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\Exceptions\MissingAbilityException;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpKernel\Exception\ServiceUnavailableHttpException;
use Throwable;

class Handler extends ExceptionHandler
{
    /**
     * Ceiling on how many absent field names a single contract-violation report
     * carries, to bound Sentry fingerprint cardinality and log line size.
     */
    private const MAX_REPORTED_FIELDS = 10;

    private const LOGGED_PUBLIC_VALIDATION_ROUTES = ['forms.answer', 'audit.track'];

    /**
     * A list of the exception types that are not reported.
     *
     * Expected business-rule exceptions (plan-limit denials, the
     * email-verification publish gate, …) are intentionally absent here: they
     * self-declare as non-reportable by implementing
     * Illuminate\Contracts\Debug\ShouldntReport, so new domain exceptions are
     * covered automatically without editing this handler. Reserve this list for
     * third-party/framework classes we cannot modify.
     *
     * @var array
     */
    protected $dontReport = [
        //
    ];

    /**
     * A list of the exception types that are not reported to Sentry.
     *
     * @var array
     */
    protected $sentryDontReport = [
        // A `php artisan tinker` session is an interactive REPL, so a syntax
        // error in something an operator typed is their typo, not a production
        // failure — pasting a `<?php` opening tag is enough to file one
        // ("Syntax error, unexpected '<' on line 1"). This is the interface every
        // psysh exception implements, so it covers the REPL's own parse and
        // runtime errors. Exceptions thrown by *application* code run from
        // tinker keep their own types and are still reported.
        \Psy\Exception\Exception::class,
    ];

    /**
     * A list of the inputs that are never flashed for validation exceptions.
     *
     * @var array
     */
    protected $dontFlash = [
        'password',
        'password_confirmation',
        'access_token',
        'refresh_token',
        'client_secret',
        'code',
        'code_verifier',
        'handoff',
        'decision_token',
        'two_factor_code',
    ];

    /**
     * Convert an authentication exception into a response.
     *
     * Formy: resolve the message through the translation layer instead of
     * echoing Laravel's hardcoded English "Unauthenticated." exception
     * message. With the Hebrew-only `SetLocale` middleware this keeps every
     * 401 body consistent with the rest of the localized API surface.
     */
    protected function unauthenticated($request, AuthenticationException $exception)
    {
        return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
    }

    public function report(Throwable $exception)
    {
        $event = McpPrivateExecutionFailure::eventFor($exception);
        $execution = McpPrivateExecution::currentEvent();
        if ($event !== null || $execution !== null) {
            if ($event !== null || $this->shouldReport($exception)) {
                $event ??= McpLogEvent::executionFailure($execution, $exception);
                Log::channel('exceptions')->error($event->message, ['mcp' => $event]);
            }

            return;
        }

        $request = request();
        if ($request instanceof \Illuminate\Http\Request && McpRequestScope::endpoint($request) !== null) {
            if ($this->shouldReport($exception)) {
                McpExceptionBoundary::report($request, $exception);
            }

            return;
        }

        // Journey requests contain write credentials and hostile DOM. Do not forward
        // their exceptions, request bodies or SQL bindings to any logging provider.
        if ($this->isJourneyRequest(request())) {
            return;
        }

        $this->logPublicValidationFailure($exception);
        $this->reportClientContractViolation($exception);

        if ($this->shouldReport($exception)) {
            if (app()->bound('sentry') && $this->sentryShouldReport($exception)) {
                $this->withSentryUserContext(function () use ($exception) {
                    app('sentry')->captureException($exception);
                });
                Log::debug('Un-handled Exception: ' . $exception->getMessage(), [
                    'exception' => $exception,
                    'file' => $exception->getFile(),
                    'line' => $exception->getLine(),
                    'trace' => $exception->getTrace(),
                ]);
            }
        }

        parent::report($exception);
    }

    /**
     * The logger Laravel's handler uses to write its own record for an
     * exception.
     *
     * Overridden to a channel without `sentry`. `report()` above already
     * captured this exception to Sentry with user context and $sentryDontReport
     * applied; the default logger would send it a second time, because the
     * `sentry` channel sits in the default `stack` and is configured with
     * `report_exceptions`, which turns any log record carrying an `exception`
     * in its context into a fully stack-traced issue.
     *
     * That produced two issues per error, distinguishable only by which
     * metadata each happened to carry. Diverting here rather than dropping
     * `sentry` from `stack` keeps handled operational errors — the ones logged
     * directly and never thrown — reporting exactly as before.
     *
     * Exceptions still reach the underlying log channel, so nothing is lost
     * from stderr or the file log.
     */
    protected function newLogger()
    {
        return Log::channel('exceptions');
    }

    /**
     * Report a 422 that our own client code caused — the one blind spot in an
     * otherwise well-instrumented stack.
     *
     * Laravel keeps ValidationException in `internalDontReport`, and it is right
     * to: a respondent mistyping an email address is not an engineering event.
     * But that same silence also covers a categorically different failure — our
     * own JavaScript sending a request the API contract says is impossible.
     * That is never user error, it is always a bug, and until now it was
     * invisible at every layer: the API does not report it, the browser catches
     * it and renders a toast, and `beforeSend` in sentry.client.config.ts drops
     * any 422 FetchError that does reach the SDK.
     *
     * We shipped exactly that. A commit about upload rate limiting deleted the
     * `intent` field from the OAuth connect call, so every "connect an account"
     * flow — Google Sheets, Stripe, Telegram — returned 422 for four weeks, and
     * we only learned about it when a customer emailed support.
     *
     * The discriminator is *absence*, not invalidity. A human who leaves a field
     * blank still sends the key, as "" or null, because the input exists in the
     * payload the form serializes. A key that is missing entirely was never
     * assembled by client code in the first place. So we report only fields that
     * failed `required` *and* are absent from the request body, which is a
     * strong enough signal to alert on and quiet enough to leave switched on.
     */
    private function reportClientContractViolation(Throwable $exception): void
    {
        if (! $exception instanceof ValidationException) {
            return;
        }

        $request = request();

        if (! $request instanceof \Illuminate\Http\Request) {
            return;
        }

        // Precognition exists to run validation and report back what would fail,
        // so its 422s are the feature working, not a contract breach.
        if ($request->isPrecognitive()) {
            return;
        }

        // An unauthenticated caller can be any script on the internet; its
        // malformed payloads say nothing about whether our client is correct.
        if (! auth()->check()) {
            return;
        }

        // Required-ness on a public submission is authored by the form owner and
        // exercised by respondents, so a missing answer there is content, not a
        // contract. Every other endpoint's shape is fixed by us.
        if ($request->route()?->getName() === 'forms.answer') {
            return;
        }

        $absent = $this->absentRequiredFields($exception);

        if ($absent === []) {
            return;
        }

        $route = $request->route()?->uri() ?? $request->path();
        $summary = sprintf(
            'Client omitted required field(s) [%s] on %s %s',
            implode(', ', $absent),
            $request->method(),
            $route
        );

        // Log unconditionally: this must stay visible where Sentry is not
        // configured at all (self-hosted, local, CI).
        Log::warning($summary, [
            'route' => $route,
            'method' => $request->method(),
            'missing_fields' => $absent,
        ]);

        if (! app()->bound('sentry')) {
            return;
        }

        /** @var \Sentry\State\HubInterface $hub */
        $hub = app('sentry');
        $hub->pushScope();

        try {
            $hub->configureScope(function (\Sentry\State\Scope $scope) use ($absent, $route, $request, $summary): void {
                // Group by endpoint + field names so a broken deploy is one
                // issue with a rising event count, not thousands of singletons.
                $scope->setFingerprint(['client-contract-violation', $route, implode(',', $absent)]);
                $scope->setTag('contract.route', $route);
                $scope->setTag('contract.fields', implode(',', $absent));
                // Field *names* only — see the body-stripping processor below.
                $scope->setContext('client_contract', [
                    'summary' => $summary,
                    'method' => $request->method(),
                    'route' => $route,
                    'missing_fields' => $absent,
                ]);

                // Strip the request body from *this* event.
                //
                // sentry-laravel registers RequestIntegration as a global event
                // processor, and its body capture is gated only by
                // `max_request_body_size` (default 'medium', 10 KB) — NOT by
                // `send_default_pii`, which we set to false. So without this,
                // every event raised here would carry the offending payload:
                // the plaintext `password` and `current_password` from
                // PATCH /settings/password, or up to 5000 recipient records
                // from a bulk send. That is exactly the exposure
                // config/sentry.php already refuses to accept for SQL bindings.
                //
                // The absent field *names* plus the route are the entire
                // diagnosis; the values add nothing and cannot be sent safely.
                $scope->addEventProcessor(function (\Sentry\Event $event): \Sentry\Event {
                    $requestData = $event->getRequest();

                    $event->setRequest(array_filter([
                        'url' => $requestData['url'] ?? null,
                        'method' => $requestData['method'] ?? null,
                    ], fn ($value) => $value !== null));

                    return $event;
                });
            });

            $hub->captureMessage($summary, \Sentry\Severity::error());
        } finally {
            $hub->popScope();
        }
    }

    /**
     * Leave a trace of a refused public submission or audit beacon.
     *
     * A 422 there is usually a respondent's typo, so it is never reported. But
     * when a form refuses every submission (a setting the API stopped
     * accepting, a field the client stopped sending), nothing anywhere showed
     * it until a customer wrote in. One line per form, route and failure shape
     * every ten minutes is enough to see that, and names nothing a respondent
     * typed: the form id, the field keys and the names of the rules that
     * failed.
     */
    private function logPublicValidationFailure(Throwable $exception): void
    {
        if (! $exception instanceof ValidationException) {
            return;
        }

        $request = request();
        if (! $request instanceof \Illuminate\Http\Request || $request->isPrecognitive()) {
            return;
        }

        $route = $request->route()?->getName();
        if (! in_array($route, self::LOGGED_PUBLIC_VALIDATION_ROUTES, true)) {
            return;
        }

        try {
            $rules = [];
            foreach ($exception->validator->failed() as $attribute => $failed) {
                $field = preg_replace('/\.\d+(?=\.|$)/', '.*', (string) $attribute);
                $rules[$field] = array_values(array_unique(array_merge($rules[$field] ?? [], array_map('strval', array_keys($failed)))));
            }
            ksort($rules);
            $rules = array_slice($rules, 0, self::MAX_REPORTED_FIELDS, true);

            $form = $request->route('form');
            $formId = $form instanceof \App\Models\Forms\Form ? $form->id : null;

            $key = 'validation-422:' . sha1(json_encode([$route, $formId, $rules]));
            if (! \Illuminate\Support\Facades\Cache::add($key, 1, now()->addMinutes(10))) {
                return;
            }

            Log::warning('PublicValidationFailed: a public request was refused as invalid.', [
                'event' => 'PublicValidationFailed',
                'route' => $route,
                'form_id' => $formId,
                'fields' => array_keys($rules),
                'rules' => $rules,
            ]);
        } catch (Throwable) {
            // A trace must never turn a 422 into a 500.
        }
    }

    /**
     * Field names that failed `required` because the client never sent the key.
     *
     * @return list<string>
     */
    private function absentRequiredFields(ValidationException $exception): array
    {
        $data = $exception->validator->getData();
        $absent = [];

        foreach ($exception->validator->failed() as $attribute => $rules) {
            // Only plain `required`. The conditional variants (`required_if`,
            // `required_with`) depend on other user-supplied answers, so an
            // omission there is not necessarily a malformed request.
            if (! array_key_exists('Required', $rules)) {
                continue;
            }

            if (Arr::has($data, $attribute)) {
                continue;
            }

            // `failed()` reports wildcard rules once per array index, so a bulk
            // send missing `recipients.*.email` arrives as 5000 separate
            // attributes. Left as-is they would each land in the fingerprint —
            // giving a *new* Sentry issue per array length, the exact opposite
            // of the grouping this is meant to achieve — and in a six-figure
            // log line. Collapse the indices back to the rule that generated
            // them.
            $absent[] = preg_replace('/\.\d+(?=\.|$)/', '.*', $attribute);
        }

        $absent = array_values(array_unique($absent));
        sort($absent);

        // A hard ceiling for the pathological case the collapse above cannot
        // reach (a request omitting dozens of distinct top-level fields). The
        // first few names are enough to identify the broken call site.
        return array_slice($absent, 0, self::MAX_REPORTED_FIELDS);
    }

    public function render($request, Throwable $e)
    {
        if ($request instanceof \Illuminate\Http\Request && McpRequestScope::endpoint($request) !== null) {
            if ($e instanceof McpSafeHttpException) {
                $response = $e->toMcpResponse($request)
                    ->header('Cache-Control', 'private, no-store, max-age=0')
                    ->header('Pragma', 'no-cache')
                    ->header('Expires', '0');
                if (McpRequestScope::isArtifact($request)) {
                    McpArtifactHttpBoundary::secure($response)->prepare($request);
                }

                return $response;
            }

            return McpExceptionBoundary::response($request, $e);
        }

        if (($event = $this->privateExecutionEvent($e)) !== null) {
            return response()->json([
                'message' => $event->message,
                'error_reference' => $event->jsonSerialize()['error_reference'],
            ], 500)->header('Cache-Control', 'private, no-store, max-age=0')
                ->header('Pragma', 'no-cache')
                ->header('Expires', '0');
        }

        if ($this->isJourneyRequest($request)) {
            $status = match (true) {
                $e instanceof \Symfony\Component\HttpKernel\Exception\HttpExceptionInterface => $e->getStatusCode(),
                $e instanceof ValidationException => 422,
                $e instanceof AuthenticationException => 401,
                $e instanceof \Illuminate\Auth\Access\AuthorizationException => 403,
                $e instanceof ModelNotFoundException => 404,
                default => 503,
            };
            $headers = $e instanceof \Symfony\Component\HttpKernel\Exception\HttpExceptionInterface ? $e->getHeaders() : [];

            return response()->json([
                'message' => 'Journey unavailable.',
                'policy' => app(\App\Service\Journey\JourneyCollector::class)->policy(),
            ], $status, $headers)->header('Cache-Control', 'no-store');
        }

        if ($e instanceof FeatureAccessDeniedException) {
            return response()->json([
                'message' => $e->getMessage(),
                'feature' => $e->feature,
                'required_tier' => $e->requiredTier,
                'current_tier' => $e->currentTier,
            ], 402);
        }

        // Signed download links (submission files, submission PDFs) are opened
        // straight in a browser tab and are the only API responses a human
        // ever reads unmediated. `AcceptsJsonMiddleware` forces JSON on the
        // whole API, which turned an expired link into a wall of raw JSON —
        // so render a real page instead when the client asked for HTML.
        if ($e instanceof InvalidSignatureException && $this->wantsHtmlResponse($request)) {
            return response()->view('errors.link-expired', [
                'appUrl' => rtrim((string) (config('app.front_url') ?: config('app.url')), '/'),
            ], 403);
        }

        if ($this->shouldReport($e) && ! in_array(app()->environment(), ['testing'])) {
            Log::channel('slack_errors')->error('Exception', [
                'exception' => $e,
                'file' => $e->getFile(),
                'line' => $e->getLine(),
                'trace' => $e->getTrace()
            ]);
        }

        return parent::render($request, $e);
    }

    public function renderForConsole($output, Throwable $e)
    {
        if (($event = $this->privateExecutionEvent($e)) !== null) {
            $output->writeln($event->message);
            $output->writeln('Error reference: '.$event->jsonSerialize()['error_reference']);

            return;
        }

        parent::renderForConsole($output, $e);
    }

    private function privateExecutionEvent(Throwable $exception): ?McpLogEvent
    {
        $event = McpPrivateExecutionFailure::eventFor($exception);
        $execution = McpPrivateExecution::currentEvent();

        return $event ?? ($execution !== null ? McpLogEvent::executionFailure($execution, $exception) : null);
    }

    private function isJourneyRequest($request): bool
    {
        return $request instanceof \Illuminate\Http\Request
            && $request->is('journey/*', 'admin/users/*/journey', 'admin/users/*/journey/*');
    }

    /**
     * Convert the given exception to an array for the JSON response body.
     *
     * Formy: the API is Hebrew-only (see SetLocale middleware), but a handful
     * of framework exceptions carry hardcoded English messages that bypass the
     * translation layer (throttle/authorization/generic 500). We swap those
     * exact framework defaults for their Hebrew equivalents here — the single
     * chokepoint every JSON error body flows through — so no English status
     * text leaks to clients. HTTP status codes and headers are untouched
     * because they are derived from the exception, not from this array. In
     * debug mode the generic "Server Error" is replaced by the real message
     * upstream, so developer diagnostics are preserved.
     */
    protected function convertExceptionToArray(Throwable $e)
    {
        $data = parent::convertExceptionToArray($e);

        $defaults = [
            'Server Error' => 'messages.http.server_error',
            'Too Many Attempts.' => 'messages.http.too_many_requests',
            'This action is unauthorized.' => 'messages.auth.forbidden',
        ];

        $exceptionMessages = [
            InvalidSignatureException::class => 'messages.http.invalid_signature',
            PostTooLargeException::class => 'messages.http.payload_too_large',
            MissingAbilityException::class => 'messages.http.missing_ability',
            MethodNotAllowedHttpException::class => 'messages.http.method_not_allowed',
            ServiceUnavailableHttpException::class => 'messages.http.service_unavailable',
            ModelNotFoundException::class => 'messages.http.not_found',
            NotFoundHttpException::class => 'messages.http.not_found',
        ];

        foreach ($exceptionMessages as $exceptionClass => $translationKey) {
            if ($e instanceof $exceptionClass) {
                $data['message'] = trans($translationKey);
                return $data;
            }
        }

        if (isset($data['message']) && is_string($data['message']) && isset($defaults[$data['message']])) {
            $data['message'] = trans($defaults[$data['message']]);
        }

        return $data;
    }

    /**
     * Whether the client navigated here expecting a web page.
     *
     * Reads the `Accept` header captured before `AcceptsJsonMiddleware`
     * rewrote it, so API clients (and tests) keep getting JSON while a
     * browser tab gets HTML.
     */
    private function wantsHtmlResponse($request): bool
    {
        return $request instanceof \Illuminate\Http\Request && AcceptsJsonMiddleware::navigatedTo($request);
    }

    private function sentryShouldReport(Throwable $e)
    {
        foreach ($this->sentryDontReport as $exceptionType) {
            if ($e instanceof $exceptionType) {
                return false;
            }
        }

        return true;
    }

    /**
     * Run the Sentry capture callback with the authenticated user attached to a
     * temporary scope, so issues are attributable to a user. We set this
     * manually (instead of relying on `send_default_pii`) to keep the captured
     * data minimal — id + email only — and push/pop the scope so the user never
     * leaks into a later request or queue job on a long-lived worker.
     */
    private function withSentryUserContext(callable $capture): void
    {
        /** @var \Sentry\State\HubInterface $hub */
        $hub = app('sentry');
        $user = $this->resolveSentryUser();

        if ($user === null) {
            $capture();

            return;
        }

        $hub->pushScope();

        try {
            $hub->configureScope(function (\Sentry\State\Scope $scope) use ($user): void {
                $scope->setUser($user);
            });

            $capture();
        } finally {
            $hub->popScope();
        }
    }

    /**
     * Resolve the current actor/user for Sentry attribution, or null when the
     * request is unauthenticated (guest forms, console, queue).
     */
    private function resolveSentryUser(): ?array
    {
        try {
            if (! auth()->check()) {
                return null;
            }

            $user = auth()->user();

            if ($user === null) {
                return null;
            }

            return array_filter([
                'id' => $user->getAuthIdentifier(),
                'email' => $user->email ?? null,
            ], fn ($value) => $value !== null);
        } catch (Throwable) {
            return null;
        }
    }
}
