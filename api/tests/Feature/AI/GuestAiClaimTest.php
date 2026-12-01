<?php

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\AI\AiGuestSession;
use App\Models\User;
use App\Rules\ValidReCaptcha;
use App\Service\AI\Guest\GuestAiCapabilities;
use App\Service\AI\Guest\GuestAiIdentity;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\Plans\PlanUsageCounter;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;

/*
 * The handoff: a guest's converted form moves into the account they sign up
 * or log in with. Once per capability, safe to repeat from that account,
 * refused from any other, and open for longer than the preview so signing up
 * never races it.
 */

beforeEach(function () {
    Storage::fake();
    Cache::flush();
    Queue::fake();
    config([
        'formy.guest_ai.enabled' => true,
        'formy.guest_ai.assume_ready_in_tests' => true,
        'services.openai.api_key' => 'test-key',
        'services.re_captcha.secret_key' => 'captcha-secret',
        'services.re_captcha.site_key' => 'captcha-site',
        'app.front_url' => 'https://formy.co.il',
        'services.openai.document_reading.qpdf_binary' => '',
    ]);
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true, 'hostname' => 'formy.co.il'])]);
});

function convertedGuestForm($test, string $status = AiFormCompletion::STATUS_COMPLETED): string
{
    $token = $test->post(route('forms.ai-guest.generate'), [
        'file' => UploadedFile::fake()->createWithContent('טופס.pdf', DocumentFixtures::pdf(2)),
        'consent' => '1',
        'consent_version' => config('formy.guest_ai.consent_version'),
        'g-recaptcha-response' => 'solved',
    ], ['Accept' => 'application/json', GuestAiIdentity::DEVICE_HEADER => 'device-' . str_repeat('a', 16)])
        ->assertCreated()
        ->json('capability');

    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = '';
    $prompt->params = ['presentation_style' => 'classic'];
    $structure = $prompt->processOutput([
        'title' => 'טופס הרשמה לחוג',
        'properties' => [['type' => 'text', 'core' => ['ref' => 'name', 'name' => 'שם מלא']]],
    ]);

    AiFormCompletion::sole()->update(['status' => $status, 'result' => $status === AiFormCompletion::STATUS_COMPLETED ? $structure : null]);

    return $token;
}

function claimGuestForm($test, ?string $token)
{
    return $test->postJson(route('forms.ai-guest.claim'), [], $token === null ? [] : [GuestAiCapabilities::HEADER => $token]);
}

it('moves the converted form into the account that signed up', function () {
    $token = convertedGuestForm($this);
    $user = User::factory()->create();
    $this->actingAs($user, 'api');

    $response = claimGuestForm($this, $token)->assertOk()
        ->assertHeader('Cache-Control', 'no-store, private')
        ->assertJsonPath('structure.title', 'טופס הרשמה לחוג');

    $completion = AiFormCompletion::sole();
    $session = AiGuestSession::sole();

    expect($response->json('ai_form_completion_id'))->toBe($completion->id)
        ->and($completion->user_id)->toBe($user->id)
        ->and($completion->ip)->toBe('')
        ->and($completion->guest)->toBeTrue()
        ->and($session->claimed_by_user_id)->toBe($user->id)
        ->and($session->claimed_at)->not->toBeNull();

    // The account reads it like any of its own generations; the guest no longer can.
    $this->getJson(route('forms.ai.show', $completion))->assertOk();
    $this->getJson(route('forms.ai-guest.show'), [GuestAiCapabilities::HEADER => $token])->assertStatus(410)->assertJsonPath('reason', 'claimed');
    $this->actingAs(User::factory()->create(), 'api')->getJson(route('forms.ai.show', $completion))->assertForbidden();
});

it('answers a repeated claim from the same account the same way, and refuses every other', function () {
    $token = convertedGuestForm($this);
    $user = User::factory()->create();

    $first = claimGuestForm($this->actingAs($user, 'api'), $token)->assertOk()->json();
    $again = claimGuestForm($this->actingAs($user, 'api'), $token)->assertOk()->json();

    expect($again)->toBe($first);

    claimGuestForm($this->actingAs(User::factory()->create(), 'api'), $token)
        ->assertStatus(409)->assertJsonPath('reason', 'claimed');
    expect(AiFormCompletion::sole()->user_id)->toBe($user->id);
});

it('lets a guest who took longer than the preview to sign up still claim the form', function () {
    $token = convertedGuestForm($this);

    $this->travel(45)->minutes();
    $this->getJson(route('forms.ai-guest.show'), [GuestAiCapabilities::HEADER => $token])->assertStatus(410)->assertJsonPath('reason', 'expired');

    claimGuestForm($this->actingAs(User::factory()->create(), 'api'), $token)->assertOk();
});

it('closes the claim when its window does', function () {
    $token = convertedGuestForm($this);
    $user = User::factory()->create();

    $this->travel(61)->minutes();
    claimGuestForm($this->actingAs($user, 'api'), $token)->assertStatus(410)->assertJsonPath('reason', 'expired');

    $this->artisan('formy:guest-ai-maintain')->assertSuccessful();
    claimGuestForm($this->actingAs($user, 'api'), $token)->assertNotFound()->assertJsonPath('reason', 'unknown');
    expect(AiFormCompletion::sole()->result)->toBeNull();
});

it('claims only a conversion that finished', function (string $status, string $reason) {
    $token = convertedGuestForm($this, $status);

    claimGuestForm($this->actingAs(User::factory()->create(), 'api'), $token)->assertStatus(409)->assertJsonPath('reason', $reason);
    expect(AiFormCompletion::sole()->user_id)->toBeNull();
})->with([
    'still running' => [AiFormCompletion::STATUS_PROCESSING, 'not_ready'],
    'failed' => [AiFormCompletion::STATUS_FAILED, 'failed'],
]);

it('needs an account and a real capability', function () {
    $token = convertedGuestForm($this);

    claimGuestForm($this, $token)->assertUnauthorized();
    $this->actingAs(User::factory()->create(), 'api');
    claimGuestForm($this, null)->assertNotFound();
    claimGuestForm($this, 'fgc_short')->assertNotFound();
    claimGuestForm($this, GuestAiCapabilities::issue()['token'])->assertNotFound();
    $this->postJson(route('forms.ai-guest.claim', ['capability' => $token]))->assertNotFound();

    expect(AiFormCompletion::sole()->user_id)->toBeNull();
});

it('claims a finished conversion even after the converter is switched off', function () {
    $token = convertedGuestForm($this);
    config(['formy.guest_ai.assume_ready_in_tests' => false, 'formy.guest_ai.enabled' => false]);

    claimGuestForm($this->actingAs(User::factory()->create(), 'api'), $token)->assertOk();
});

it('claims a finished conversion even while new ones are paused', function () {
    $token = convertedGuestForm($this);
    $this->artisan('formy:guest-ai', ['action' => 'pause'])->assertSuccessful();

    claimGuestForm($this->actingAs(User::factory()->create(), 'api'), $token)->assertOk();
});

it('charges the new account nothing and links the form to the conversion when it is saved', function () {
    $token = convertedGuestForm($this);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $claimed = claimGuestForm($this, $token)->assertOk()->json();

    expect(DB::table('plan_usage_counters')->where('metric', PlanUsageCounter::METRIC_AI_GENERATIONS)->count())->toBe(0);

    $skeleton = (new \App\Http\Resources\FormResource($this->makeForm($user, $workspace)))->toArray(request());
    $saved = $this->postJson(route('open.forms.store'), array_merge(
        $skeleton,
        $claimed['structure'],
        ['workspace_id' => $workspace->id, 'ai_form_completion_ids' => [$claimed['ai_form_completion_id']]],
    ))->assertSuccessful();

    expect(AiFormCompletion::sole()->form_id)->toBe($saved->json('form.id'));
    $this->getJson(route('forms.ai.origin', $saved->json('form.slug')))->assertOk()->assertJsonPath('ai_origin.prompt', '');
});

it('lists the claim as the one guest route behind sign-in', function () {
    $route = collect(app('router')->getRoutes()->getRoutes())->first(fn ($route) => $route->getName() === 'forms.ai-guest.claim');

    expect($route->methods())->toContain('POST')
        ->and($route->gatherMiddleware())->toContain('resolve.actor')->toContain('auth.multi');
});
