<?php

namespace Tests\Helpers;

use App\Models\User;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use LogicException;

final class McpAccountReadFixtures
{
    public static function passwords(): array
    {
        return [
            'passwordless' => [null], 'empty' => [''], 'spaces' => ['   '],
            'tabs' => ["\t\t"], 'crlf' => ["\r\n"], 'vertical tab' => ["\x0B"],
            'mixed native whitespace' => [" \t\n\r\x0B "], 'zero string' => ['0'],
            'hash' => ['native_hash'], 'form feed is filled' => ["\x0C"],
            'nonbreaking space is filled' => ["\u{00A0}"], 'em space is filled' => ["\u{2003}"],
        ];
    }

    public static function user(?string $password = 'native_hash', bool $verified = true, string $mfa = 'absent'): User
    {
        $user = User::factory()->create([
            'password' => $password === 'native_hash' ? Hash::make('Abcd@1234') : $password,
            'email_verified_at' => $verified ? now() : null,
        ]);
        if ($mfa !== 'absent') {
            $user->twoFactorAuth()->make()->forceFill([
                ...config('two-factor.totp'),
                'label' => 'Account fixture',
                'shared_secret' => 'ACCOUNT_MFA_SECRET_CANARY',
                'recovery_codes' => collect([['code' => 'ACCOUNT_RECOVERY_CANARY', 'used_at' => null]]),
                'safe_devices' => collect([['token' => 'ACCOUNT_DEVICE_CANARY']]),
                'enabled_at' => $mfa === 'confirmed' ? now() : null,
                'recovery_codes_generated_at' => now(),
            ])->save();
        }

        return $user->fresh();
    }

    public static function source(int $bytes = 262144): McpStoredReadSource
    {
        $schemas = OperationSchemaRegistry::application();

        return new McpStoredReadSource(new McpRuntimeLimits(maxSourceBytes: $bytes), $schemas, new MetadataProjector($schemas));
    }

    public static function ambiguousMfaStates(): array
    {
        return [
            'pending then confirmed' => ['pending', true],
            'confirmed then pending' => ['confirmed', false],
            'pending twice' => ['pending', false],
            'confirmed twice' => ['confirmed', true],
        ];
    }

    public static function duplicateMfa(User $user, bool $enabled = true): void
    {
        $mfa = $user->twoFactorAuth;
        if (! $mfa->exists) {
            throw new LogicException('The ambiguous MFA fixture requires a persisted native row.');
        }
        $attributes = $mfa->getRawOriginal();
        unset($attributes['id']);
        DB::table($mfa->getTable())->insert([...$attributes, 'enabled_at' => $enabled ? now() : null]);
        $user->unsetRelation('twoFactorAuth');
    }

    public static function native(User $user): array
    {
        return [
            'user_id' => $user->id, 'name' => $user->name, 'email' => $user->email,
            'email_verified' => $user->hasVerifiedEmail(),
            'two_factor_enabled' => $user->hasTwoFactorEnabled(),
            'can_change_email' => $user->canChangeEmail(),
        ];
    }
}
