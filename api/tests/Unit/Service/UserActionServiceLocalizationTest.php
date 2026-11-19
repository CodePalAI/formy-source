<?php

use App\Mail\UserBlockedEmail;
use App\Models\User;
use App\Service\UserActionService;
use Illuminate\Support\Facades\Mail;

uses(\Tests\TestCase::class);

it('stores diagnostic block reasons but emails the separate Hebrew public reason', function () {
    $this->app->setLocale('en');
    $this->app->setFallbackLocale('en');
    Mail::fake();

    $user = User::factory()->create();
    $diagnosticReason = 'Credential harvesting detected in email body';
    $publicReason = trans('messages.spam.automated_block_reason', [], 'he');

    (new UserActionService())->block($user, $diagnosticReason, null, $publicReason);

    expect($user->fresh()->getLastBlock()['reason'])->toBe($diagnosticReason);
    Mail::assertSent(UserBlockedEmail::class, function (UserBlockedEmail $mail) use ($diagnosticReason, $publicReason) {
        $html = $mail->render();

        return $mail->reason === $publicReason
            && preg_match('/[\x{0590}-\x{05FF}]/u', $mail->reason) === 1
            && str_contains($html, $publicReason)
            && !str_contains($html, $diagnosticReason);
    });
});
