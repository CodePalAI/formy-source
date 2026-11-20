<?php

namespace App\Service\Audit;

use Closure;

/**
 * Work done on behalf of a form's respondent, who is never an audit actor.
 *
 * The public submission path already treats the respondent as anonymous: it
 * authorises the answer as a guest (`Gate::forUser(null)`) and stores no
 * account on the response. The audit trail was the exception. The client
 * sends the dashboard token with every API call, so anyone signed in to Formy
 * who filled in someone else's form was written into that form's audit rows
 * by id, name and email, anonymous questionnaires included, and the owner's
 * activity log then listed them as a workspace member.
 *
 * While this scope is open, {@see AuditLogger} does not take the actor from
 * the request's authentication. A caller that names an actor explicitly is
 * still honoured. `impersonator_id` comes from the token's own claim, so a
 * support session that submits a form stays visible as one.
 */
final class RespondentRequest
{
    private static int $depth = 0;

    public static function run(Closure $work): mixed
    {
        self::$depth++;

        try {
            return $work();
        } finally {
            self::$depth--;
        }
    }

    public static function active(): bool
    {
        return self::$depth > 0;
    }
}
