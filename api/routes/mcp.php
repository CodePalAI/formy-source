<?php

use App\Http\Controllers\Mcp\McpConnectionController;
use App\Http\Controllers\Mcp\McpConsentController;
use App\Http\Controllers\Mcp\McpOAuthController;
use App\Http\Middleware\Mcp\AuthenticateMcpBrowser;
use App\Http\Middleware\Mcp\McpOAuthBoundary;
use Illuminate\Support\Facades\Route;

Route::name('mcp.')->group(function () {
    Route::middleware(McpOAuthBoundary::class.':metadata')->group(function () {
        Route::get('.well-known/oauth-authorization-server/{issuerPath?}', [McpOAuthController::class, 'serverMetadata'])
            ->where('issuerPath', '.*')->name('oauth.metadata');
        Route::get('.well-known/oauth-protected-resource/{resourcePath?}', [McpOAuthController::class, 'resourceMetadata'])
            ->where('resourcePath', '.*')->name('oauth.resource-metadata');
    });
    Route::prefix('mcp/oauth')->name('oauth.')->middleware(McpOAuthBoundary::class)->group(function () {
        Route::get('authorize', [McpOAuthController::class, 'begin'])->middleware('throttle:mcp.authorize')->name('authorize');
        Route::post('token', [McpOAuthController::class, 'token'])->middleware('throttle:mcp.token')->name('token');
        Route::post('register', [McpOAuthController::class, 'register'])->middleware('throttle:mcp.register')->name('register');
    });
    Route::post('mcp/oauth/revoke', [McpOAuthController::class, 'revoke'])
        ->middleware([McpOAuthBoundary::class.':revocation', 'throttle:mcp.revoke'])->name('oauth.revoke');
    Route::prefix('mcp')->middleware([
        McpOAuthBoundary::class.':browser',
        AuthenticateMcpBrowser::class,
        'throttle:mcp.browser',
    ])->group(function () {
        Route::post('consent-requests/{consentRequest}/bind', [McpConsentController::class, 'bind'])
            ->middleware(McpOAuthBoundary::class.':issuance')->whereUuid('consentRequest')->name('consent.bind');
        Route::post('consent-requests/{consentRequest}/decision', [McpConsentController::class, 'decide'])
            ->middleware(McpOAuthBoundary::class.':issuance')->whereUuid('consentRequest')->name('consent.decide');
        Route::get('connections', [McpConnectionController::class, 'index'])->name('connections.index');
        Route::get('connections/{connection}', [McpConnectionController::class, 'show'])->whereUuid('connection')->name('connections.show');
        Route::delete('connections/{connection}', [McpConnectionController::class, 'destroy'])->whereUuid('connection')->name('connections.destroy');
        Route::put('connections/{connection}/grants', [McpConnectionController::class, 'reduce'])->whereUuid('connection')->name('connections.reduce');
    });
});
