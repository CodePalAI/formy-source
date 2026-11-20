<?php

namespace App\Listeners\Audit;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use Illuminate\Auth\Events\Attempting;
use Illuminate\Auth\Events\Failed;
use Illuminate\Auth\Events\Lockout;
use Illuminate\Auth\Events\Login;
use Illuminate\Auth\Events\Logout;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Auth\Events\Registered;
use Illuminate\Auth\Events\Verified;
use Illuminate\Events\Dispatcher;

/**
 * Authentication and account-security events.
 *
 * These are the rows an operator reaches for first during an incident — "when
 * did this account last sign in", "was there a burst of failures before the
 * password changed" — and they come free from the framework's own auth events,
 * so nothing in the login flow has to remember to call us.
 *
 * A failed attempt is recorded with `status = failure` and *without* the
 * submitted password, obviously, but also without confirming whether the
 * address exists: `user_exists` is metadata for an operator reading one row,
 * not a response anyone unauthenticated can see.
 */
class AuthAuditSubscriber
{
    public function subscribe(Dispatcher $events): void
    {
        $events->listen(Login::class, [self::class, 'handleLogin']);
        $events->listen(Logout::class, [self::class, 'handleLogout']);
        $events->listen(Failed::class, [self::class, 'handleFailed']);
        $events->listen(Lockout::class, [self::class, 'handleLockout']);
        $events->listen(Registered::class, [self::class, 'handleRegistered']);
        $events->listen(PasswordReset::class, [self::class, 'handlePasswordReset']);
        $events->listen(Verified::class, [self::class, 'handleVerified']);
        $events->listen(Attempting::class, [self::class, 'handleAttempting']);
    }

    public function handleLogin(Login $event): void
    {
        $user = $event->user instanceof User ? $event->user : null;

        AuditLogger::record('auth.login', [
            'actor' => $user,
            'target' => $user,
            'summary' => 'User signed in.',
            'meta' => array_filter([
                'guard' => $event->guard,
                'remember' => $event->remember ?: null,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function handleLogout(Logout $event): void
    {
        $user = $event->user instanceof User ? $event->user : null;

        AuditLogger::record('auth.logout', [
            'actor' => $user,
            'target' => $user,
            'summary' => 'User signed out.',
            'meta' => ['guard' => $event->guard],
        ]);
    }

    /**
     * A wrong password is an ordinary event; a *series* of them is the signal.
     * The row carries the attempted address so the series can be counted, and
     * the credential keys are never copied out of the payload.
     */
    public function handleFailed(Failed $event): void
    {
        $user = $event->user instanceof User ? $event->user : null;
        $email = $this->attemptedEmail($event->credentials, $user);

        AuditLogger::failure('auth.login_failed', [
            'actor' => null,
            'category' => AdminAuditLog::CATEGORY_SECURITY,
            'target' => $user,
            'summary' => 'Sign-in attempt rejected.',
            'meta' => array_filter([
                'guard' => $event->guard,
                'email' => $email,
                'user_exists' => $user instanceof User,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function handleLockout(Lockout $event): void
    {
        AuditLogger::failure('security.lockout', [
            'actor' => null,
            'summary' => 'Too many sign-in attempts; the address was throttled.',
            'meta' => array_filter([
                'email' => $this->attemptedEmail((array) $event->request->only('email'), null),
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function handleRegistered(Registered $event): void
    {
        $user = $event->user instanceof User ? $event->user : null;

        AuditLogger::record('auth.registered', [
            'actor' => $user,
            'target' => $user,
            'summary' => 'Account created.',
            'meta' => array_filter([
                'template_registration' => $user
                    ? app(\App\Service\Forms\TemplateSourceAttribution::class)->registrationIntent(request(), $user) : null,
                'email' => $user?->email,
                'name' => $user?->name,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function handlePasswordReset(PasswordReset $event): void
    {
        $user = $event->user instanceof User ? $event->user : null;

        AuditLogger::record('password.reset', [
            'actor' => $user,
            'category' => AdminAuditLog::CATEGORY_SECURITY,
            'target' => $user,
            'summary' => 'Password was reset.',
        ]);
    }

    public function handleVerified(Verified $event): void
    {
        $user = $event->user instanceof User ? $event->user : null;

        AuditLogger::record('email.verified', [
            'actor' => $user,
            'target' => $user,
            'summary' => 'Email address verified.',
        ]);
    }

    /**
     * The attempt itself is not recorded — one row per sign-in is `auth.login`
     * or `auth.login_failed`, and logging both would double every entry on the
     * busiest action in the app. This exists so the subscriber owns the whole
     * auth surface and a future need (say, recording the client of an attempt
     * that never resolves) has an obvious home.
     */
    public function handleAttempting(Attempting $event): void
    {
        // Intentionally empty; see the docblock.
    }

    /**
     * @param  array<string, mixed>  $credentials
     */
    private function attemptedEmail(array $credentials, ?User $user): ?string
    {
        $email = $credentials['email'] ?? null;
        if (is_string($email) && trim($email) !== '') {
            return mb_substr(trim($email), 0, 191);
        }

        return $user?->email;
    }
}
