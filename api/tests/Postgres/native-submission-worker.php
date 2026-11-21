<?php

use App\Exceptions\FormRevisionException;
use App\Exceptions\SubmissionRevisionException;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\FormSubmissionOperations;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\NativeSubmissionPostgresTestCase;

require dirname(__DIR__, 2).'/vendor/autoload.php';

try {
    McpPostgresHarness::boot();
    $input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
    McpOperations::configure();
    config($input['config']);
    NativeSubmissionPostgresTestCase::nativeEvents();
    $payload = $input['payload'];
    $row = FormSubmission::findOrFail($payload['row_id']);
    $form = Form::findOrFail($payload['form_id']);
    $actor = User::findOrFail($payload['actor_id']);
    echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
    flush();
    if (trim(fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Missing native response start barrier.');
    }
    $work = static function () use ($input, $payload, $row, $form, $actor): array {
        $action = str_replace('_hold', '', $input['action']);
        if ($action === 'row_edit') {
            $row->data = [...$row->data, 'answer' => $payload['answer']];
            $row->saveQuietly();

            return ['revision' => $row->submission_revision];
        }
        if ($action === 'owner_edit') {
            $saved = app(FormSubmissionOperations::class)->replace(
                $actor,
                $form,
                $row->id,
                $payload['form_revision'],
                $payload['row_revision'],
                ['answer' => $payload['answer'], 'email' => 'response@example.test'],
            );

            return ['revision' => $saved->submission_revision];
        }
        if (in_array($action, ['public_edit', 'public_match', 'public_send'], true)) {
            $body = [
                'expected_form_revision' => $payload['form_revision'],
                'answer' => $payload['answer'], 'email' => 'response@example.test',
            ];
            if ($action === 'public_send') {
                $body += ['send_key' => $payload['send_key'], 'send_attempt' => $payload['send_attempt']];
            }
            if ($action === 'public_edit') {
                $body += [
                    'submission_hash' => $payload['public_id'],
                    'expected_submission_revision' => $payload['row_revision'],
                ];
            }
            $job = new StoreFormSubmissionJob($form, $body);
            $job->handle();

            return $job->publicAcknowledgement();
        }
        if ($action === 'delete') {
            return ['deleted' => app(DeleteFormSubmission::class)->deleteReviewed(
                $actor,
                $form,
                $payload['form_revision'],
                $payload['selection'] ?? [$row->id => $payload['row_revision']],
            )];
        }
        if ($action === 'form_edit') {
            app(FormDefinitionOperations::class)->locked(
                $actor,
                $form,
                $payload['form_revision'],
                static fn (Form $locked) => $locked->update(['title' => 'Changed definition']),
            );

            return ['revision' => $form->definition_revision];
        }

        throw new RuntimeException('Unknown native response race action.');
    };
    try {
        $result = str_ends_with($input['action'], '_hold')
            ? DB::transaction(static function () use ($work): array {
                $result = $work();
                echo "HELD\n";
                flush();
                if (trim(fgets(STDIN)) !== 'CONTINUE') {
                    throw new RuntimeException('Missing native response commit barrier.');
                }

                return $result;
            })
            : $work();
        echo json_encode(['result' => $result], JSON_THROW_ON_ERROR)."\n";
    } catch (FormRevisionException|SubmissionRevisionException $exception) {
        echo json_encode(['error' => $exception->errorCode, 'status' => $exception->getStatusCode()], JSON_THROW_ON_ERROR)."\n";
    } catch (ModelNotFoundException) {
        echo json_encode(['error' => 'not_found', 'status' => 404], JSON_THROW_ON_ERROR)."\n";
    }
} catch (Throwable $exception) {
    fwrite(STDERR, get_class($exception).': '.$exception->getMessage()."\n");
    exit(1);
}
