<?php

use App\Http\Middleware\AuthenticateJWT;
use App\Service\Auth\UserAgentFingerprint;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Tymon\JWTAuth\Facades\JWTAuth;
use Tymon\JWTAuth\Payload;

function createJwtMiddlewareRequest(string $userAgent = 'Different Browser'): Request
{
    return Request::create('/api/open/forms', 'GET', [], [], [], [
        'HTTP_USER_AGENT' => $userAgent,
        'HTTP_AUTHORIZATION' => 'Bearer fake-token',
    ]);
}

function mockJwtPayloadWithUserAgent(string $userAgent): Payload
{
    $payload = Mockery::mock(Payload::class);
    $payload->shouldReceive('get')->with('impersonating')->andReturn(false);
    $payload->shouldReceive('get')->with('ua')->andReturn(Hash::make($userAgent));

    JWTAuth::shouldReceive('parseToken->getPayload')->andReturn($payload);

    return $payload;
}

function mockJwtPayloadWithFingerprint(string $userAgent): Payload
{
    $payload = Mockery::mock(Payload::class);
    $payload->shouldReceive('get')->with('impersonating')->andReturn(false);
    $payload->shouldReceive('get')->with('ua')->andReturn(UserAgentFingerprint::hash($userAgent));

    JWTAuth::shouldReceive('parseToken->getPayload')->andReturn($payload);

    return $payload;
}

it('defaults jwt user agent validation to enabled', function () {
    expect(config('app.jwt_skip_ip_ua_validation'))->toBeFalse();
});

it('keeps jwt validation enabled in the docker production env template', function () {
    $envDocker = file_get_contents(base_path('.env.docker'));

    expect($envDocker)->toContain('JWT_SKIP_IP_UA_VALIDATION=false');
});

it('skips jwt user agent validation before token parsing when configured', function () {
    config([
        'app.jwt_skip_ip_ua_validation' => true,
        'app.front_api_secret' => 'front-secret',
    ]);

    JWTAuth::shouldReceive('parseToken')->never();

    $middleware = new AuthenticateJWT();
    $request = createJwtMiddlewareRequest('Different Browser');

    $response = $middleware->handle($request, fn () => response('ok'));

    expect($response->getStatusCode())->toBe(200)
        ->and($response->getContent())->toBe('ok');
});

it('rejects jwt requests when user agent does not match token claim', function () {
    config([
        'app.jwt_skip_ip_ua_validation' => false,
        'app.front_api_secret' => 'front-secret',
    ]);

    mockJwtPayloadWithUserAgent('Mozilla/5.0 (Valid Browser)');
    // The token must NOT be blacklisted: a fingerprint mismatch has to stay
    // recoverable, otherwise one false positive kills the session permanently.
    Auth::shouldReceive('invalidate')->never();

    $middleware = new AuthenticateJWT();
    $request = createJwtMiddlewareRequest('Different Browser');

    $response = $middleware->handle($request, fn () => response('ok'));

    expect($response->getStatusCode())->toBe(401)
        ->and($response->getData(true))->toBe([
            'message' => 'The request browser fingerprint is invalid.',
            'code' => AuthenticateJWT::INVALID_ORIGIN_USER_AGENT,
        ]);
});

it('accepts a jwt after the browser updates its version', function () {
    config([
        'app.jwt_skip_ip_ua_validation' => false,
        'app.front_api_secret' => 'front-secret',
    ]);

    mockJwtPayloadWithFingerprint(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    );

    $middleware = new AuthenticateJWT();
    $request = createJwtMiddlewareRequest(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
    );

    $response = $middleware->handle($request, fn () => response('ok'));

    expect($response->getStatusCode())->toBe(200)
        ->and($response->getContent())->toBe('ok');
});

it('accepts legacy tokens that hashed the raw user agent', function () {
    config([
        'app.jwt_skip_ip_ua_validation' => false,
        'app.front_api_secret' => 'front-secret',
    ]);

    $userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0 Safari/537.36';

    // Pre-normalization tokens stored Hash::make($rawUserAgent); they must keep
    // working across the deploy instead of signing everyone out at once.
    mockJwtPayloadWithUserAgent($userAgent);

    $middleware = new AuthenticateJWT();
    $response = $middleware->handle(createJwtMiddlewareRequest($userAgent), fn () => response('ok'));

    expect($response->getStatusCode())->toBe(200);
});

it('still rejects a different browser on the same platform', function () {
    config([
        'app.jwt_skip_ip_ua_validation' => false,
        'app.front_api_secret' => 'front-secret',
    ]);

    mockJwtPayloadWithFingerprint(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    );

    $middleware = new AuthenticateJWT();
    $request = createJwtMiddlewareRequest(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0'
    );

    $response = $middleware->handle($request, fn () => response('ok'));

    expect($response->getStatusCode())->toBe(401);
});

/*
 * The client ends the session on a 401 - except the one that only says the
 * browser changed, which it tells by its `code` and keeps the session for.
 */
describe('a 401 the session survives', function () {
    beforeEach(function () {
        config(['app.jwt_skip_ip_ua_validation' => false]);
        $this->chromeMac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
        $this->safariIphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1';
        $this->user = App\Models\User::factory()->create();
        // Signed in on a Mac, in Chrome: the token carries that browser's fingerprint.
        $this->token = $this->withHeader('User-Agent', $this->chromeMac)
            ->postJson('/login', ['email' => $this->user->email, 'password' => 'Abcd@1234'])
            ->assertSuccessful()->json('token');
        // Each request read from its own token, as a request is in production (a process of its own):
        // never the user the login left on the guard, nor the token an earlier request left on the
        // middleware's JWTAuth or the guard's JWT (one that does not parse keeps the one before).
        $this->get = function (?string $token, string $userAgent) {
            app('auth')->forgetGuards();
            app('tymon.jwt.auth')->unsetToken();
            app('tymon.jwt')->unsetToken();
            $request = $token === null ? $this->withoutToken() : $this->withToken($token);

            return $request->withHeader('User-Agent', $userAgent)->getJson('/user');
        };
    });

    it('says a token used from another browser was refused for that only, and keeps the token', function () {
        // The same token on an iPhone, in Safari.
        ($this->get)($this->token, $this->safariIphone)
            ->assertStatus(401)
            ->assertExactJson(['message' => trans('messages.auth.invalid_origin_user_agent'), 'code' => 'invalid_origin_user_agent']);

        // Never blacklisted: the browser it was minted in is still signed in.
        ($this->get)($this->token, $this->chromeMac)
            ->assertSuccessful()
            ->assertJsonPath('id', $this->user->id);
    });

    it('ends the session, with no code, for a token that expired, is invalid or is missing', function () {
        // Expired: its lifetime and a minute later, in the browser it was minted in.
        $this->travel(config('jwt.ttl') + 1)->minutes();
        $expired = ($this->get)($this->token, $this->chromeMac)->assertStatus(401);
        // Expired, and from another browser too: the session ends, no code.
        $expiredElsewhere = ($this->get)($this->token, $this->safariIphone)->assertStatus(401);
        $this->travelBack();
        $invalid = ($this->get)('not-a-token', $this->chromeMac)->assertStatus(401);
        $missing = ($this->get)(null, $this->chromeMac)->assertStatus(401);
        expect($missing->baseRequest->headers->has('Authorization'))->toBeFalse();

        foreach ([$expired, $expiredElsewhere, $invalid, $missing] as $response) {
            expect($response->json())->toHaveKey('message')->not->toHaveKey('code');
        }
    });
});

/*
 * On this code the client retries a respondent's request once without its
 * token (an answer, an upload, a signer's code, a payment). That is safe only
 * while the code comes from the global middleware alone, before the router:
 * no route middleware, no throttle, no binding and no controller ran, so the
 * refused request left nothing behind for the retry to repeat.
 */
describe('the code a refused request is retried on', function () {
    beforeEach(function () {
        config(['app.jwt_skip_ip_ua_validation' => false]);
        // The throttle the suite switches off: here, whether it ran is the point.
        $this->withMiddleware(Illuminate\Routing\Middleware\ThrottleRequests::class);
        $this->chromeMac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
        $this->safariIphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1';
        $owner = $this->createUser();
        $this->form = $this->createForm($owner, $this->createUserWorkspace($owner));
        // A respondent signed in on a Mac, in Chrome, who opens the form on an iPhone, in Safari.
        $respondent = App\Models\User::factory()->create();
        $this->token = $this->withHeader('User-Agent', $this->chromeMac)
            ->postJson('/login', ['email' => $respondent->email, 'password' => 'Abcd@1234'])
            ->assertSuccessful()->json('token');
        $this->matched = 0;
        Illuminate\Support\Facades\Event::listen(Illuminate\Routing\Events\RouteMatched::class, function () {
            $this->matched++;
        });
        $this->send = function (string $method, string $url, ?string $token, array $data = []) {
            app('auth')->forgetGuards();
            app('tymon.jwt.auth')->unsetToken();
            app('tymon.jwt')->unsetToken();
            $this->matched = 0;
            $request = ($token === null ? $this->withoutToken() : $this->withToken($token))->withHeader('User-Agent', $this->safariIphone);

            return $request->json($method, $url, $data);
        };
    });

    it('comes from the global middleware alone, never from a route\'s', function () {
        $kernel = app(Illuminate\Contracts\Http\Kernel::class);
        $onRoutes = collect(app('router')->getRoutes()->getRoutes())
            ->filter(fn (Illuminate\Routing\Route $route) => in_array(AuthenticateJWT::class, $route->gatherMiddleware(), true))
            ->map(fn (Illuminate\Routing\Route $route) => $route->uri())->values()->all();
        // Who says the code, in the application's own code: the middleware alone.
        $sayers = collect(Illuminate\Support\Facades\File::allFiles(app_path()))
            ->filter(fn ($file) => $file->getExtension() === 'php' && preg_match('/invalid_origin_user_agent|INVALID_ORIGIN_USER_AGENT/', $file->getContents()) === 1)
            ->map(fn ($file) => Illuminate\Support\Str::after($file->getPathname(), base_path() . DIRECTORY_SEPARATOR))->values()->all();

        expect($kernel->getGlobalMiddleware())->toContain(AuthenticateJWT::class)
            ->and(collect($kernel->getMiddlewareGroups())->flatten()->all())->not->toContain(AuthenticateJWT::class)
            ->and(array_values($kernel->getRouteMiddleware()))->not->toContain(AuthenticateJWT::class)
            ->and($onRoutes)->toBe([])
            ->and($sayers)->toBe(['app/Http/Middleware/AuthenticateJWT.php']);
    });

    it('refuses a respondent\'s request before any route runs', function (string $method, string $name) {
        $response = ($this->send)($method, route($name, $this->form->slug), $this->token)->assertStatus(401)->assertJsonPath('code', 'invalid_origin_user_agent');

        // No route was matched: no route middleware, throttle, binding or controller ran.
        expect($this->matched)->toBe(0)
            ->and($response->headers->has('X-RateLimit-Limit'))->toBeFalse();
    })->with([
        'an answer' => ['POST', 'forms.answer'],
        'an upload' => ['POST', 'forms.upload-file'],
        'an upload\'s signed URL' => ['POST', 'forms.signed-storage-url'],
        'an upload completed' => ['POST', 'forms.uploads.complete'],
        'a signer\'s code asked for' => ['POST', 'forms.signer-verification.request'],
        'a signer\'s code confirmed' => ['POST', 'forms.signer-verification.confirm'],
        'a payment' => ['POST', 'forms.stripe-connect.create-intent'],
        'the form opened' => ['GET', 'forms.view'],
    ]);

    it('leaves no answer and spends no allowance when an answer is refused, so its retry is the only one', function () {
        $answer = $this->generateFormSubmissionData($this->form);
        $url = route('forms.answer', $this->form->slug);

        $refused = ($this->send)('POST', $url, $this->token, $answer)->assertStatus(401)->assertJsonPath('code', 'invalid_origin_user_agent');
        expect($this->matched)->toBe(0)
            ->and($refused->headers->has('X-RateLimit-Remaining'))->toBeFalse()
            ->and($this->form->submissions()->count())->toBe(0);

        // The client's retry, without the token: routed, throttled from a full allowance, and the one answer.
        $retried = ($this->send)('POST', $url, null, $answer)->assertSuccessful();
        expect($this->matched)->toBe(1)
            ->and((int) $retried->headers->get('X-RateLimit-Remaining'))->toBe((int) $retried->headers->get('X-RateLimit-Limit') - 1)
            ->and($this->form->submissions()->count())->toBe(1);
    });
});
