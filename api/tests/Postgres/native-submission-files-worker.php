<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileErasure;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileReader;
use App\Service\Forms\Submissions\Files\SubmissionFileReference;
use App\Service\Forms\Submissions\Files\SubmissionFileContent;
use App\Service\Forms\Submissions\Files\SubmissionFileState;
use App\Service\Forms\Submissions\Files\SubmissionFileTarget;
use App\Service\WorkspaceMemberships;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\NativeEntitlementPostgresTestCase;
use Tests\Helpers\SubmissionFiles;
use Tests\Helpers\SubmissionFileTestFilesystem;

require dirname(__DIR__, 2).'/vendor/autoload.php';

try {
    McpPostgresHarness::boot();
    $input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
    McpOperations::configure();
    config($input['config']);
    NativeEntitlementPostgresTestCase::nativeEvents();
    $payload = $input['payload'];
    if (isset($payload['at'])) {
        Carbon::setTestNow($payload['at']);
        CarbonImmutable::setTestNow($payload['at']);
    }
    $held = false;
    $barrier = static function (string $phase) use ($payload, &$held): void {
        if ($held || ($payload['barrier'] ?? null) !== $phase) {
            return;
        }
        $held = true;
        echo "HELD\n";
        flush();
        if (trim(fgets(STDIN)) !== 'CONTINUE') {
            throw new RuntimeException('Missing native file release barrier.');
        }
    };
    Storage::swap(new SubmissionFileTestFilesystem(app(), $barrier, ($payload['barrier'] ?? null) === 'partial_write'));
    if (($payload['barrier'] ?? null) === 'cleanup_credit') {
        DB::listen(static function ($query) use ($barrier): void {
            if (str_starts_with($query->sql, 'update "submission_file_budgets"')) {
                $barrier('cleanup_credit');
            }
        });
    }
    $trace = [];
    $readerRoots = [];
    $readerPhase = 0;
    DB::listen(static function ($query) use (&$trace, &$readerRoots, &$readerPhase, $input, $barrier): void {
        if (str_starts_with($query->sql, 'update "submission_file_objects"')
            && in_array(SubmissionFileState::Writing->value, $query->bindings, true)) {
            $barrier('reservation');
        }
        if ($input['action'] === 'move'
            && str_contains($query->sql, 'from "forms"') && str_contains($query->sql, 'for update')) {
            $barrier('move_form_locked');
        }
        if (in_array($input['action'], ['read', 'describe'], true)) {
            if (str_contains($query->sql, 'from "users"') && str_contains($query->sql, 'for no key update')) {
                $readerRoots[] = ['user', $query->bindings[0]];
            } elseif (str_contains($query->sql, 'from "native_entitlement_policy_state"') && str_contains($query->sql, 'for share')) {
                $readerRoots[] = ['state'];
            } elseif (str_contains($query->sql, 'from "workspaces"') && str_contains($query->sql, 'for update')) {
                $readerRoots[] = ['workspace', ...$query->bindings];
            } elseif (str_contains($query->sql, 'from "forms"') && str_contains($query->sql, 'for update')) {
                if (!preg_match('/"forms"\."id" in \(([0-9]+)\)/', $query->sql, $match)) {
                    throw new RuntimeException('Expected exactly one native read form root.');
                }
                $readerRoots[] = ['form', (int) $match[1]];
            }
        }
        if (str_contains($query->sql, 'for update')) {
            foreach (['submission_file_capacity', 'submission_file_budgets', 'submission_file_objects', 'form_submissions'] as $table) {
                if (str_contains($query->sql, '"'.$table.'"')) {
                    $trace[] = $table;
                    if ($table === 'submission_file_objects' && in_array($input['action'], ['read', 'describe'], true)) {
                        $barrier('reader_phase_'.++$readerPhase);
                    }
                }
            }
        }
    });
    echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
    flush();
    if (trim(fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Missing native file start barrier.');
    }
    try {
        if ($input['action'] === 'erase') {
            app(SubmissionFileErasure::class)->execute($payload['deletion_id']);
            $result = ['erased' => true];
        } elseif ($input['action'] === 'move') {
            $actor = User::findOrFail($payload['actor_id']);
            $form = Form::whereKey($payload['form_id'])->where('workspace_id', $payload['original_workspace_id'])->firstOrFail();
            $destination = Workspace::findOrFail($payload['destination_id']);
            Gate::forUser($actor)->authorize('update', $form);
            Gate::forUser($actor)->authorize('ownsWorkspace', $destination);
            $move = static function (Form $locked) use ($actor, $destination, $payload): array {
                $locked->workspace_id = $destination->id;
                $locked->creator_id = $actor->id;
                $saved = $payload['writer'] === 'quiet' ? $locked->saveQuietly() : $locked->save();
                if (!$saved) {
                    throw new RuntimeException('The native move was vetoed.');
                }

                return [
                    'workspace_id' => $locked->workspace_id,
                    'definition_revision' => $locked->definition_revision, 'etag' => $locked->definitionEtag(),
                ];
            };
            if ($payload['writer'] === 'quiet') {
                \App\Service\Forms\FormRevision::check($form, $payload['original_form_revision']);
                $result = $move($form);
            } else {
                $result = app(FormDefinitionOperations::class)->locked(
                    $actor,
                    $form,
                    $payload['original_form_revision'],
                    $move,
                    additionalWorkspaceIds: [$destination->id],
                );
            }
        } elseif (in_array($input['action'], ['read', 'describe'], true)) {
            $method = $input['action'] === 'read' ? 'readOwner' : 'describeOwner';
            $read = app(SubmissionFileReader::class)->{$method}(
                User::findOrFail($payload['actor_id']),
                Form::findOrFail($payload['form_id']),
                $payload['row_id'],
                $payload['field_id'] ?? 'upload',
                SubmissionFileReference::fromString($payload['reference']),
            );
            $metadata = $read instanceof SubmissionFileContent ? $read->descriptor() : $read;
            $result = ['metadata' => get_object_vars($metadata), 'roots' => $readerRoots, 'phases' => $readerPhase];
            if ($read instanceof SubmissionFileContent) {
                $result['body'] = $read->body();
            }
            $barrier('reader_returned');
        } elseif ($input['action'] === 'block_actor') {
            User::findOrFail($payload['actor_id'])->update(['blocked_at' => now()]);
            $result = ['blocked' => true];
        } elseif ($input['action'] === 'role') {
            $user = User::findOrFail($payload['actor_id']);
            $workspace = Workspace::findOrFail($payload['workspace_id']);
            app(WorkspaceMemberships::class)->locked($user, $workspace, function ($user, $workspace): void {
                app(WorkspaceMemberships::class)->changeRoleLocked($user, $workspace, 'readonly');
            });
            $result = ['role' => 'readonly'];
        } elseif ($input['action'] === 'downgrade') {
            User::findOrFail($payload['actor_id'])->subscriptions()->firstOrFail()->update(['status' => 'canceled']);
            $result = ['plan' => 'free'];
        } elseif ($input['action'] === 'legacy_usage') {
            \App\Service\Storage\WorkspaceStorageService::add($payload['workspace_id'], 1024);
            $result = ['legacy_bytes' => 1024];
        } else {
            $actor = User::findOrFail($payload['actor_id']);
            $form = Form::findOrFail($payload['form_id']);
            $row = isset($payload['row_id']) ? FormSubmission::findOrFail($payload['row_id']) : null;
            if (isset($payload['original_workspace_id'])) {
                $target = $row === null
                    ? SubmissionFileTarget::ownerCreate(
                        $actor,
                        $payload['original_workspace_id'],
                        $form->id,
                        $payload['original_form_revision'],
                    )
                    : SubmissionFileTarget::ownerUpdate(
                        $actor,
                        $payload['original_workspace_id'],
                        $form->id,
                        $row->id,
                        $payload['original_form_revision'],
                        $payload['original_submission_revision'],
                    );
            } else {
                $target = SubmissionFiles::target($actor, $form, $row);
            }
            $staging = app(SubmissionFileStaging::class);
            $sourcePath = config('submission-files.root').'-inputs/'.getmypid().'.txt';
            file_put_contents($sourcePath, $payload['contents'] ?? 'hello');
            $file = new UploadedFile($sourcePath, 'proof.txt', 'text/plain', UPLOAD_ERR_OK, true);
            if (isset($payload['candidate_id'])) {
                \Illuminate\Support\Str::createUuidsUsingSequence([
                    \Ramsey\Uuid\Uuid::fromString($payload['candidate_id']),
                    \Ramsey\Uuid\Uuid::uuid4(),
                ]);
            }
            $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload($file));
            \Illuminate\Support\Str::createUuidsNormally();
            echo 'PREPARED:'.$prepared->id."\n";
            flush();
            $barrier('prepared');
            $saved = null;
            if ($input['action'] === 'adopt') {
                $saved = $staging->withPrepared($target, [$prepared], function ($scope, $form, $fresh, $adoption) use ($target, $prepared, $barrier, $payload) {
                    if ($fresh === null) {
                        $fresh = $form->submissions()->create([
                            'status' => 'completed', 'data' => ['upload' => [$prepared->reference()]],
                        ]);
                    }
                    $adoption->attach($scope, $fresh, $target->field('upload'), $prepared);
                    if ($target->submissionId !== null) {
                        $fresh->update(['data' => [...$fresh->data, 'upload' => [$prepared->reference()]]]);
                    }
                    $barrier('adoption');
                    if ($payload['expire_in_body'] ?? false) {
                        Carbon::setTestNow(now()->addSeconds(61));
                        CarbonImmutable::setTestNow(now());
                    }

                    return $fresh;
                });
            }
            $result = ['id' => $prepared->id, 'row_id' => $saved?->id];
        }
        echo json_encode(['ok' => true, 'result' => $result, 'trace' => $trace], JSON_THROW_ON_ERROR)."\n";
    } catch (Throwable $exception) {
        $code = $exception instanceof SubmissionFileException
            ? $exception->failure->value
            : (new ReflectionClass($exception))->getShortName();
        $failure = ['ok' => false, 'error' => $code, 'trace' => $trace];
        if ($exception instanceof ValidationException) {
            $failure['validation_errors'] = $exception->errors();
        }
        if ($exception instanceof \Illuminate\Database\QueryException) {
            $failure['sql_state'] = $exception->errorInfo[0] ?? null;
            $failure['database_error'] = $exception->errorInfo[2] ?? null;
        }
        echo json_encode($failure, JSON_THROW_ON_ERROR)."\n";
    } finally {
        if (isset($sourcePath) && is_file($sourcePath)) {
            unlink($sourcePath);
        }
    }
} catch (Throwable $exception) {
    fwrite(STDERR, get_class($exception).': '.$exception->getMessage()."\n".$exception->getTraceAsString()."\n");
    exit(1);
}
