<?php

use App\Http\Middleware\Evidence\EnsureEvidenceOperator;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Laragear\TwoFactor\Models\TwoFactorAuthentication;

it('rejects impersonated evidence administration sessions', function () {
    Route::get('evidence-test/no-impersonation', fn () => ['ok' => true])
        ->middleware(['auth:api', 'evidence.no-impersonation']);

    $user = User::factory()->create();
    $token = auth()->claims(['admin_impersonating' => true, 'impersonator_id' => 999])->login($user);

    $this->withToken($token)->getJson('/evidence-test/no-impersonation')
        ->assertForbidden()
        ->assertExactJson(['code' => 'impersonation_not_allowed']);
});

it('sets admin evidence role for admins', function () {
    config(['opnform.admin_emails' => ['admin@example.test']]);
    $user = User::factory()->create(['email' => 'admin@example.test']);
    $request = Request::create('/admin/signing-service/status');
    $request->setUserResolver(fn () => $user);

    $response = (new EnsureEvidenceOperator())->handle($request, fn ($request) => response()->json([
        'role' => $request->attributes->get('evidence_role'),
    ]));

    expect($response->getStatusCode())->toBe(200)
        ->and($response->getData(true)['role'])->toBe('admin');
});

it('allows configured emergency contacts only when two factor is enabled', function () {
    config(['evidence.emergency_contacts' => ['ops@example.test']]);
    $user = User::factory()->create(['email' => 'ops@example.test']);
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    $request = Request::create('/admin/signing-service/status');
    $request->setUserResolver(fn () => $user);

    $response = (new EnsureEvidenceOperator())->handle($request, fn ($request) => response()->json([
        'role' => $request->attributes->get('evidence_role'),
    ]));

    expect($response->getStatusCode())->toBe(200)
        ->and($response->getData(true)['role'])->toBe('emergency');
});

it('forbids non operators and emergency contacts without two factor', function () {
    config(['evidence.emergency_contacts' => ['ops@example.test']]);
    $user = User::factory()->create(['email' => 'ops@example.test']);
    $request = Request::create('/admin/signing-service/status');
    $request->setUserResolver(fn () => $user);

    $response = (new EnsureEvidenceOperator())->handle($request, fn () => response()->json(['ok' => true]));

    expect($response->getStatusCode())->toBe(403);
});
