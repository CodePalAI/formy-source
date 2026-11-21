<?php

namespace App\Console\Commands;

use App\Service\Auth\SesEmailVerificationEventProcessor;
use App\Service\Email\SesEventProcessor;
use Aws\Sqs\SqsClient;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Throwable;

class ConsumeSesEmailEvents extends Command
{
    protected $signature = 'formy:consume-ses-email-events {--max-batches=5}';

    protected $description = 'Consume SES delivery events for the email ledger and verification telemetry';

    public function handle(
        SesEmailVerificationEventProcessor $processor,
        SesEventProcessor $ledgerProcessor,
    ): int {
        $queueUrl = config('services.ses_events.event_queue_url');
        if (! is_string($queueUrl) || $queueUrl === '') {
            return Command::SUCCESS;
        }

        $client = new SqsClient([
            'version' => 'latest',
            'region' => config('services.ses_events.region'),
        ]);
        $processed = 0;
        $maxBatches = max(1, min((int) $this->option('max-batches'), 20));

        for ($batch = 0; $batch < $maxBatches; $batch++) {
            $messages = $client->receiveMessage([
                'QueueUrl' => $queueUrl,
                'MaxNumberOfMessages' => 10,
                'WaitTimeSeconds' => 0,
                'VisibilityTimeout' => 30,
            ])->get('Messages') ?? [];

            if ($messages === []) {
                break;
            }

            foreach ($messages as $message) {
                try {
                    $payload = json_decode((string) ($message['Body'] ?? ''), true, 512, JSON_THROW_ON_ERROR);
                    $processor->process($payload);

                    // Failure-isolated from the verification pipeline above,
                    // which has been running in production on its own. A bug
                    // in the newer ledger path must not stop this queue from
                    // draining, or leave events redelivering indefinitely.
                    try {
                        $ledgerProcessor->process($payload);
                    } catch (Throwable $exception) {
                        Log::warning('Could not record an SES event on the email ledger.', [
                            'exception' => $exception::class,
                        ]);
                    }

                    $client->deleteMessage([
                        'QueueUrl' => $queueUrl,
                        'ReceiptHandle' => $message['ReceiptHandle'],
                    ]);
                    $processed++;
                } catch (Throwable $exception) {
                    Log::warning('Could not process SES email event.', [
                        'exception' => $exception::class,
                    ]);
                }
            }
        }

        $this->line("Processed {$processed} SES email event(s)");

        return Command::SUCCESS;
    }
}
