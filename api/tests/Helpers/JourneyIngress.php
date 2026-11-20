<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Support\Str;

final class JourneyIngress
{
    public static function configure(): void
    {
        config(['journey.enabled' => true, 'journey.public_enabled' => true, 'journey.replay_enabled' => false]);
    }

    public static function authenticate(?User $visitor): void
    {
        McpOAuth::resetAuth();
        test()->flushHeaders();
        if ($visitor) {
            test()->actingAs($visitor, 'api');
        }
    }

    public static function fixture(Form $form, ?User $visitor = null, string $surface = 'public'): array
    {
        self::authenticate($visitor);
        $token = test()->postJson('/journey/contexts')->assertOk()->json('token');
        $path = $surface === 'authoring' ? '/open/forms/'.$form->slug : '/forms/'.$form->slug;
        $proof = test()->getJson($path)->assertOk()->json('journey_context');
        expect($proof)->toBeString();

        return [
            'token' => $token,
            'event' => self::visit([
                'path' => $surface === 'authoring' ? '/forms/[form]/edit' : '/forms/[form]',
                'route' => $surface === 'authoring' ? 'forms-slug-edit' : 'forms-slug',
                'form_context' => $proof,
            ]),
        ];
    }

    public static function visit(array $overrides = []): array
    {
        return array_replace([
            'type' => 'visit', 'id' => (string) Str::uuid(), 'session_id' => (string) Str::uuid(),
            'tab_id' => (string) Str::uuid(), 'path' => '/pricing', 'route' => 'pricing',
            'started_at' => now()->subSeconds(10)->toIso8601String(), 'observed_at' => now()->toIso8601String(),
            'active_ms' => 1000, 'ended' => false, 'replay_status' => 'not_recorded',
        ], $overrides);
    }

    public static function payload(array $fixture, array $overrides = []): array
    {
        return array_replace(['context_token' => $fixture['token'], 'events' => [$fixture['event']]], $overrides);
    }
}
