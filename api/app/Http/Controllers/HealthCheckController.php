<?php

namespace App\Http\Controllers;

// Base controller
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Contracts\Redis\Factory as RedisFactory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Http\JsonResponse;
use Throwable;

class HealthCheckController extends Controller
{
    public function apiCheck(): JsonResponse
    {
        // This controller action should only be reachable if config('app.self_hosted') is true
        // due to the routing configuration.

        $checks = [
            'database' => false,
            'redis' => false,
        ];
        $overallStatus = true;

        try {
            DB::connection()->getPdo();
            $checks['database'] = true;
        } catch (Throwable $e) {
            Log::error('Health check: Database connection failed', ['exception' => $e->getMessage()]);
            $overallStatus = false;
        }

        try {
            /** @var mixed $redisConnection */
            $redisConnection = app(RedisFactory::class)->connection();
            $method = 'ping';
            $redisConnection->{$method}();
            $checks['redis'] = true;
        } catch (Throwable $e) {
            Log::error('Health check: Redis connection failed', ['exception' => $e->getMessage()]);
            $overallStatus = false;
        }

        // Which template files the API serves owned templates from: "bundled"
        // in production. Reported, never a failure: the API still answers
        // everything else without them (TemplateContentFiles::source()).
        $templateContent = app(TemplateContentFiles::class)->source();

        if ($overallStatus) {
            return response()->json([
                'status' => 'ok',
                'dependencies' => $checks,
                'template_content' => $templateContent,
            ]);
        }

        return response()->json([
            'status' => 'error',
            'dependencies' => $checks,
            'template_content' => $templateContent,
        ], 503);
    }
}
