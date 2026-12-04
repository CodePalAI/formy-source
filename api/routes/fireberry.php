<?php

/*
 * Formy for Fireberry (Fireberry CRM app, private in Milestone 1).
 *
 * Fireberry serves the app's components from their own origins and frames
 * them inside app.fireberry.com, so nothing here can use Formy's cookies or
 * sign-in. Components prove a person by an emailed code or a first-party
 * popup, then call with `X-Formy-Fireberry-Session`; the three components
 * share a partitioned refresh cookie. CORS for this prefix is handled by
 * FireberryCors (exact component origins only). Stateless like the CashCow
 * routes, with their own limiters. See docs/fireberry-integration-runbook.md.
 *
 * Included from routes/api.php.
 */

use App\Http\Controllers\Fireberry\FireberryBootstrapController;
use App\Http\Controllers\Fireberry\FireberryConnectController;
use App\Http\Controllers\Fireberry\FireberryConnectionController;
use App\Http\Controllers\Fireberry\FireberryHandoffController;
use App\Http\Controllers\Fireberry\FireberryLinkApprovalController;
use App\Http\Controllers\Fireberry\FireberryRecordsController;
use App\Http\Controllers\Fireberry\FireberryReturnsController;
use App\Http\Controllers\Fireberry\FireberrySessionController;
use App\Http\Controllers\Fireberry\FireberryStateController;
use App\Http\Controllers\Fireberry\FireberryTemplatesController;
use App\Http\Middleware\Fireberry\AuthenticateFireberrySession;
use Illuminate\Support\Facades\Route;

Route::prefix('fireberry/v1')->name('fireberry.')->withoutMiddleware([
    'throttle:formy.api',
    \App\Http\Middleware\EncryptCookies::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \App\Http\Middleware\ImpersonationMiddleware::class,
    \App\Http\Middleware\CheckUserIsBlocked::class,
    \App\Http\Middleware\TrackUserActivity::class,
])->group(function () {
    Route::get('/bootstrap', [FireberryBootstrapController::class, 'show'])
        ->middleware('throttle:formy.fireberry.public')->name('bootstrap');
    Route::post('/beacon', [FireberryBootstrapController::class, 'beacon'])
        ->middleware('throttle:formy.fireberry.beacon')->name('beacon');

    Route::prefix('connect')->name('connect.')->middleware('throttle:formy.fireberry.public')->group(function () {
        Route::post('/start', [FireberryConnectController::class, 'start'])
            ->middleware('throttle:formy.fireberry.code')->name('start');
        Route::post('/resend', [FireberryConnectController::class, 'resend'])
            ->middleware('throttle:formy.fireberry.code')->name('resend');
        Route::post('/verify', [FireberryConnectController::class, 'verify'])->name('verify');
        Route::post('/finish', [FireberryConnectController::class, 'finish'])->name('finish');
        Route::post('/popup', [FireberryConnectController::class, 'popup'])->name('popup');
        Route::post('/popup/exchange', [FireberryConnectController::class, 'popupExchange'])->name('popup.exchange');
        Route::post('/popup/cancel', [FireberryConnectController::class, 'popupCancel'])->name('popup.cancel');
    });

    Route::post('/session/refresh', [FireberrySessionController::class, 'refresh'])
        ->middleware('throttle:formy.fireberry.public')->name('session.refresh');
    Route::post('/session/signout', [FireberrySessionController::class, 'signout'])
        ->middleware('throttle:formy.fireberry.public')->name('session.signout');

    // The popup page on formy.co.il (same-origin, signed in first-party).
    Route::get('/link-requests/{state}', [FireberryLinkApprovalController::class, 'show'])
        ->where('state', '[A-Za-z0-9]{48}')
        ->middleware('throttle:formy.fireberry.public')->name('link-requests.show');
    Route::post('/link-requests/{state}/approve', [FireberryLinkApprovalController::class, 'approve'])
        ->where('state', '[A-Za-z0-9]{48}')
        // Never from an impersonation session: approving links a CRM to the
        // account and leads to a full sign-in through the handoff.
        ->middleware(['auth:api', \App\Http\Middleware\CheckUserIsBlocked::class, 'evidence.no-impersonation', 'throttle:formy.fireberry.public'])
        ->name('link-requests.approve');

    Route::middleware([AuthenticateFireberrySession::class, 'throttle:formy.fireberry.app'])->group(function () {
        Route::get('/state', [FireberryStateController::class, 'show'])->name('state');

        Route::get('/templates', [FireberryTemplatesController::class, 'index'])->name('templates.index');
        Route::post('/templates/{template}/check', [FireberryTemplatesController::class, 'check'])->whereNumber('template')->name('templates.check');
        Route::put('/templates/{template}', [FireberryTemplatesController::class, 'update'])->whereNumber('template')->name('templates.update');
        Route::put('/templates/{template}/mapping', [FireberryTemplatesController::class, 'mapping'])->whereNumber('template')->name('templates.mapping');

        Route::get('/records/{object}/{record}', [FireberryRecordsController::class, 'show'])
            ->whereNumber('object')->where('record', '[A-Fa-f0-9-]{36}')->name('records.show');
        Route::post('/fill-links', [FireberryRecordsController::class, 'send'])->name('fill-links.store');
        Route::post('/fill-links/{link}/cancel', [FireberryRecordsController::class, 'cancel'])->where('link', '[0-9A-Za-z]{26}')->name('fill-links.cancel');
        Route::post('/fill-links/{link}/remind', [FireberryRecordsController::class, 'remind'])->where('link', '[0-9A-Za-z]{26}')->name('fill-links.remind');
        Route::get('/fill-links/{link}/document', [FireberryRecordsController::class, 'document'])->where('link', '[0-9A-Za-z]{26}')->name('fill-links.document');

        Route::get('/returns/{return}', [FireberryReturnsController::class, 'show'])->whereNumber('return')->name('returns.show');
        Route::get('/returns/{return}/file', [FireberryReturnsController::class, 'file'])->whereNumber('return')->name('returns.file');
        Route::post('/returns/{return}/claim', [FireberryReturnsController::class, 'claim'])->whereNumber('return')->name('returns.claim');
        Route::post('/returns/{return}/applied', [FireberryReturnsController::class, 'applied'])->whereNumber('return')->name('returns.applied');
        Route::post('/returns/{return}/decisions', [FireberryReturnsController::class, 'decisions'])->whereNumber('return')->name('returns.decisions');

        Route::get('/activity', [FireberryConnectionController::class, 'activity'])->name('activity');
        Route::post('/events', [FireberryConnectionController::class, 'event'])->name('events');
        Route::post('/token', [FireberryConnectionController::class, 'storeToken'])->name('token.store');
        Route::delete('/token', [FireberryConnectionController::class, 'destroyToken'])->name('token.destroy');
        Route::get('/members', [FireberryConnectionController::class, 'members'])->name('members.index');
        Route::post('/members/{member}/approve', [FireberryConnectionController::class, 'approveMember'])->whereNumber('member')->name('members.approve');
        Route::post('/members/{member}/revoke', [FireberryConnectionController::class, 'revokeMember'])->whereNumber('member')->name('members.revoke');
        Route::delete('/connection', [FireberryConnectionController::class, 'disconnect'])->name('connection.destroy');
        Route::post('/handoff', [FireberryHandoffController::class, 'store'])->name('handoff.store');
    });
});

// formy.co.il trades a Fireberry handoff for an ordinary sign-in (same-origin).
Route::post('/auth/handoff/exchange', [FireberryHandoffController::class, 'exchange'])
    ->middleware('throttle:formy.fireberry.public')
    ->name('fireberry.handoff.exchange');
