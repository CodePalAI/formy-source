<?php

namespace Tests\TestHelpers;

use App\Models\Email\EmailBroadcast;
use Illuminate\Mail\MailManager;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;

trait EmailBroadcastTestHelpers
{
    protected function useBroadcastTransport(): ArrayTransport
    {
        config(['mail.default' => 'array', 'mail.mailers.array' => ['transport' => 'array']]);
        $manager = new MailManager(app());
        Mail::swap($manager);

        return $manager->mailer('array')->getSymfonyTransport();
    }

    protected function assertBroadcastSentCount(int $count): void
    {
        $this->assertCount($count, Mail::mailer('array')->getSymfonyTransport()->messages());
    }

    protected function reviewedBroadcastTransition(EmailBroadcast $broadcast, string $action, array $data = []): TestResponse
    {
        $data = ['action' => $action] + $data;
        $review = $this->postJson('/admin/email-broadcasts/'.$broadcast->uuid.'/review', $data)->assertOk();

        return $this->postJson('/admin/email-broadcasts/'.$broadcast->uuid.'/transition', $data + [
            'review_fingerprint' => $review->json('fingerprint'),
        ]);
    }
}
