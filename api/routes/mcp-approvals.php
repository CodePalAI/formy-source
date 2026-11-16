<?php

use App\Http\Controllers\Mcp\McpApprovalController;
use App\Http\Middleware\Mcp\AuthenticateMcpBrowser;
use App\Http\Middleware\Mcp\McpOAuthBoundary;
use Illuminate\Support\Facades\Route;

Route::middleware([McpOAuthBoundary::class.':browser', AuthenticateMcpBrowser::class, 'throttle:mcp.browser'])
    ->prefix('mcp/approvals')
    ->group(function (): void {
        Route::post('{approval}/bind', [McpApprovalController::class, 'bind'])->whereUuid('approval')->name('mcp.approvals.bind');
        Route::post('{approval}/decision', [McpApprovalController::class, 'decision'])->whereUuid('approval')->name('mcp.approvals.decision');
    });
