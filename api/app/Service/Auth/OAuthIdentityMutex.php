<?php

namespace App\Service\Auth;

use App\Models\OAuthProvider;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use LogicException;

final class OAuthIdentityMutex
{
    public function subject(mixed $subject): string
    {
        if (is_int($subject) && $subject >= 0) {
            $subject = (string) $subject;
        }
        if (! is_string($subject) || $subject === '' || ! mb_check_encoding($subject, 'UTF-8')
            || mb_strlen($subject, 'UTF-8') > 255 || str_contains($subject, "\0")) {
            throw new NativeOAuthLoginException('oauth_identity_invalid');
        }

        return $subject;
    }

    public function key(string $provider, string $subject): string
    {
        return hash('sha256', json_encode(['native-oauth-row/v1', $provider, $this->subject($subject)], JSON_THROW_ON_ERROR));
    }

    public function lock(string $key): void
    {
        if (DB::transactionLevel() < 1 || ! preg_match('/^[a-f0-9]{64}$/D', $key)) {
            throw new LogicException('Native OAuth identity locks require a canonical key and an actor transaction.');
        }
        DB::table('oauth_identity_mutexes')->upsert([['identity_key' => $key]], ['identity_key'], ['identity_key']);
        if (DB::table('oauth_identity_mutexes')->where('identity_key', $key)->lockForUpdate()->first() === null) {
            throw new LogicException('Native OAuth identity mutex was not persisted.');
        }
    }

    public function tuple(string $provider, string $subject): Builder
    {
        $expression = match (DB::connection()->getDriverName()) {
            'pgsql' => 'provider COLLATE "C" = ? AND provider_user_id COLLATE "C" = ?',
            'sqlite' => 'provider COLLATE BINARY = ? AND provider_user_id COLLATE BINARY = ?',
            'mysql', 'mariadb' => 'BINARY provider = ? AND BINARY provider_user_id = ?',
            default => throw new LogicException('Unsupported native OAuth identity database driver.'),
        };

        return OAuthProvider::query()->whereRaw($expression, [$provider, $subject]);
    }

    public function sole(string $provider, string $subject): ?OAuthProvider
    {
        $rows = $this->tuple($provider, $subject)->orderBy('id')->limit(2)->get();
        if ($rows->count() > 1) {
            throw new NativeOAuthLoginException('oauth_identity_ambiguous');
        }
        $row = $rows->first();
        if ($row !== null && $row->identity_key !== null
            && ! hash_equals($this->key($provider, $subject), $row->identity_key)) {
            throw new NativeOAuthLoginException('oauth_identity_invalid');
        }

        return $row;
    }
}
