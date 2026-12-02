<?php

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Http\Middleware\Mcp\BootMcpResource;
use App\Mcp\FormyMcpResource;
use Illuminate\Support\Facades\Route;

Route::match(['GET', 'HEAD', 'POST', 'DELETE'], '/mcp', FormyMcpResource::class)
    ->middleware(['throttle:mcp.resource-ip', AuthenticateMcp::class, 'throttle:mcp.resource', BootMcpResource::class])
    ->name('mcp.resource');
