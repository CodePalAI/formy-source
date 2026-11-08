<?php

namespace App\Service\Auth;

use App\Exceptions\EmailVerificationRequiredException;
use App\Models\User;

class EmailVerificationGate
{
    public const TYPE = 'email_verification_required';
    public const CODE_PUBLISH_FORMS = 'publish_forms';
    public const FEATURE_FORMS = 'forms';
    public const CODE_INVITE_MEMBERS = 'invite_members';
    public const FEATURE_WORKSPACE = 'workspace';
    public const CODE_CONNECT_PAYMENTS = 'connect_payments';
    public const FEATURE_PAYMENTS = 'payments';
    public const CODE_CONNECT_MORNING = 'connect_morning';
    public const FEATURE_MORNING = 'morning';

    public static function canPublishForms(User $user): bool
    {
        return $user->email_verified_at !== null;
    }

    public static function assertCanPublishForms(User $user, array $context = []): void
    {
        if (self::canPublishForms($user)) {
            return;
        }

        throw new EmailVerificationRequiredException(
            verificationCode: self::CODE_PUBLISH_FORMS,
            feature: self::FEATURE_FORMS,
            context: $context,
        );
    }

    /**
     * FORMY-SEC-1b: an unverified account may belong to whoever registered
     * someone else's address. Anyone it let into a workspace would keep
     * reading it after the address's owner claims the account
     * (OAuthUserService::claimUnverifiedAccount).
     */
    public static function canInviteMembers(User $user): bool
    {
        return $user->email_verified_at !== null;
    }

    public static function assertCanInviteMembers(User $user): void
    {
        if (self::canInviteMembers($user)) {
            return;
        }

        throw new EmailVerificationRequiredException(
            verificationCode: self::CODE_INVITE_MEMBERS,
            feature: self::FEATURE_WORKSPACE,
        );
    }

    /**
     * FORMY-SEC-1c: the same reasoning as invites. An unverified account's
     * registrant could attach their own Cardcom terminal or Morning account
     * before the address's owner claims it, and the owner's forms would then
     * take payments or issue documents through the registrant's business.
     */
    public static function canConnectAccounts(User $user): bool
    {
        return $user->email_verified_at !== null;
    }

    public static function assertCanConnectPayments(User $user): void
    {
        if (self::canConnectAccounts($user)) {
            return;
        }

        throw new EmailVerificationRequiredException(
            verificationCode: self::CODE_CONNECT_PAYMENTS,
            feature: self::FEATURE_PAYMENTS,
        );
    }

    public static function assertCanConnectMorning(User $user): void
    {
        if (self::canConnectAccounts($user)) {
            return;
        }

        throw new EmailVerificationRequiredException(
            verificationCode: self::CODE_CONNECT_MORNING,
            feature: self::FEATURE_MORNING,
        );
    }

    public static function buildPublishWarning(array $context = []): array
    {
        return [
            'type' => self::TYPE,
            'code' => self::CODE_PUBLISH_FORMS,
            'feature' => self::FEATURE_FORMS,
            'message' => trans('messages.email_verification.publish_forms_soft'),
            'context' => $context ?: null,
        ];
    }
}
