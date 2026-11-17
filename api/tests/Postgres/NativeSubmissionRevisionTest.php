<?php

namespace Tests\Postgres;

use App\Exceptions\SubmissionRevisionException;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Forms\Submissions\FormSubmissionOperations;
use App\Service\Forms\Submissions\SubmissionJsonPreserver;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Tests\Helpers\NativeSubmissionPostgresTestCase;

final class NativeSubmissionRevisionTest extends NativeSubmissionPostgresTestCase
{
    public function test_quiet_model_writers_compare_the_actual_committed_revision_after_blocking(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        $body = $this->responsePayload($actor, $form, $row);
        $winner = $this->startWorkers([['row_edit_hold', $body]])[0];
        $this->assertHolding($winner);
        $loser = $this->startWorkers([['row_edit', [...$body, 'answer' => 'Stale']]]);
        $this->assertBlocked($loser);
        $this->releaseWorker($winner);
        $this->assertSame(2, $this->results([$winner])[0]['result']['revision']);
        $this->assertSame('submission_revision_conflict', $this->results($loser)[0]['error']);
        $this->assertSame('Winner', $row->fresh()->data['answer']);
    }

    public function test_owner_replacements_cannot_rebase_a_stale_browser_intent(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        $body = $this->responsePayload($actor, $form, $row);
        $winner = $this->startWorkers([['owner_edit_hold', $body]])[0];
        $this->assertHolding($winner);
        $loser = $this->startWorkers([['owner_edit', [...$body, 'answer' => 'Stale']]]);
        $this->assertBlocked($loser);
        $this->releaseWorker($winner);
        $this->assertSame(2, $this->results([$winner])[0]['result']['revision']);
        $this->assertSame(412, $this->results($loser)[0]['status']);
        $this->assertSame(2, $row->fresh()->submission_revision);
    }

    public function test_public_uuid_intents_recheck_their_exact_version_under_real_roots(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        $body = $this->responsePayload($actor, $form, $row);
        $winner = $this->startWorkers([['public_edit_hold', $body]])[0];
        $this->assertHolding($winner);
        $loser = $this->startWorkers([['public_edit', [...$body, 'answer' => 'Stale']]]);
        $this->assertBlocked($loser);
        $this->releaseWorker($winner);
        $receipt = $this->results([$winner])[0]['result'];
        $this->assertSame(2, $receipt['submission_revision']);
        $this->assertSame($row->public_id, $receipt['submission_hash']);
        $this->assertSame(412, $this->results($loser)[0]['status']);
        $this->assertSame(1, $form->submissions()->count());
    }

    public function test_configured_matching_is_a_serial_atomic_intent_without_a_new_edit_capability(): void
    {
        [$actor, , $form, $row] = $this->responseFixture(['database_fields_update' => ['email']]);
        $body = $this->responsePayload($actor, $form, $row);
        $first = $this->startWorkers([['public_match_hold', $body]])[0];
        $this->assertHolding($first);
        $second = $this->startWorkers([['public_match', [...$body, 'answer' => 'Second intent']]]);
        $this->assertBlocked($second);
        $this->releaseWorker($first);
        foreach ([$this->results([$first])[0], $this->results($second)[0]] as $result) {
            $this->assertSame('matched', $result['result']['submission_target']);
            $this->assertArrayNotHasKey('submission_hash', $result['result']);
            $this->assertArrayNotHasKey('submission_revision', $result['result']);
            $this->assertArrayNotHasKey('etag', $result['result']);
        }
        $this->assertSame(1, $form->submissions()->count());
        $this->assertSame('Second intent', $row->fresh()->data['answer']);
        $this->assertSame(3, $row->fresh()->submission_revision);
    }

    public function test_a_repeated_public_send_waits_for_its_first_try_and_updates_that_response(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        $body = [
            ...$this->responsePayload($actor, $form, $row),
            'send_key' => '22222222-2222-4222-8222-222222222222',
            'send_attempt' => 1,
        ];
        $first = $this->startWorkers([['public_send_hold', $body]])[0];
        $this->assertHolding($first);
        $retry = $this->startWorkers([['public_send', [...$body, 'answer' => 'Edited before retry', 'send_attempt' => 2]]]);
        $this->assertBlocked($retry);
        $this->releaseWorker($first);
        $stored = $this->results([$first])[0]['result'];
        $repeated = $this->results($retry)[0]['result'];
        $this->assertSame($stored['submission_hash'], $repeated['submission_hash']);
        $this->assertSame(2, $repeated['submission_revision']);
        $this->assertArrayNotHasKey('send_kept', $repeated);
        $this->assertSame(2, $form->submissions()->count());
        $landed = FormSubmission::query()->where('public_id', $stored['submission_hash'])->firstOrFail();
        $this->assertSame('Edited before retry', $landed->data['answer']);
        $this->assertSame(2, DB::table('form_submission_send_keys')->where('form_submission_id', $landed->id)->value('attempt'));
    }

    public function test_one_stale_delete_target_preserves_the_entire_frozen_selection(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        $other = $form->submissions()->create(['data' => [], 'status' => 'completed'])->refresh();
        $body = $this->responsePayload($actor, $form, $row);
        $winner = $this->startWorkers([['row_edit_hold', $body]])[0];
        $this->assertHolding($winner);
        $delete = $this->startWorkers([['delete', [...$body, 'selection' => [$row->id => 1, $other->id => 1]]]]);
        $this->assertBlocked($delete);
        $this->releaseWorker($winner);
        $this->results([$winner]);
        $this->assertSame(412, $this->results($delete)[0]['status']);
        $this->assertSame(2, $form->submissions()->count());
        $this->assertSame(0, DB::table('form_submission_file_deletions')
            ->where('path', 'like', 'forms/'.$form->id.'/submissions/%')->count());
    }

    public function test_form_definition_changes_fence_response_writers_after_the_root_wait(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        $body = $this->responsePayload($actor, $form, $row);
        $definition = $this->startWorkers([['form_edit_hold', $body]])[0];
        $this->assertHolding($definition);
        $edit = $this->startWorkers([['public_edit', $body]]);
        $this->assertBlocked($edit);
        $this->releaseWorker($definition);
        $this->results([$definition]);
        $this->assertSame('form_revision_conflict', $this->results($edit)[0]['error']);
        $this->assertSame(1, $row->fresh()->submission_revision);
        $this->assertSame('Original', $row->fresh()->data['answer']);
    }

    public function test_aba_changes_never_revalidate_a_previously_reviewed_answer(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        $first = $row->submission_revision;
        $answers = $row->data;
        $row->update(['data' => [...$answers, 'answer' => 'Intermediate']]);
        $row->update(['data' => $answers]);
        $this->assertSame(3, $row->submission_revision);
        try {
            app(FormSubmissionOperations::class)->replace($actor, $form, $row->id, $form->definition_revision, $first, ['answer' => 'Overwrite']);
            $this->fail('An ABA change accepted a stale owner revision.');
        } catch (SubmissionRevisionException $exception) {
            $this->assertSame(412, $exception->getStatusCode());
        }
        $this->assertSame($answers, $row->fresh()->data);
    }

    public function test_actual_pg_json_keeps_untouched_decimal_empty_object_and_history_values(): void
    {
        [, , , $row] = $this->responseFixture();
        $raw = '{"amount":12345678901234567890.123456789,"rows":[{"price":999999999999999999.999999999,"label":"before","object":{}}]}';
        DB::table('form_submissions')->where('id', $row->id)->update([
            'data' => $raw,
            'meta' => '{"history":{"amount":999999999999999999.123456789,"object":{}}}',
        ]);
        $row->refresh();
        $answers = $row->data;
        $answers['rows'][0]['label'] = 'after';
        $row->update(['data' => $answers]);
        $stored = $row->fresh()->getRawOriginal('data');
        $this->assertStringContainsString('12345678901234567890.123456789', $stored);
        $this->assertStringContainsString('999999999999999999.999999999', $stored);
        $this->assertStringContainsString('"object": {}', $stored);
        $this->assertStringContainsString('"label": "after"', $stored);
        $this->assertStringContainsString('999999999999999999.123456789', $row->fresh()->getRawOriginal('meta'));
        $row->refresh();
        $row->data = $row->data;
        $row->save();
        $this->assertSame(2, $row->submission_revision);
        $this->assertSame($stored, $row->fresh()->getRawOriginal('data'));
    }

    public function test_actual_pg_json_preserves_moved_cells_but_rejects_ambiguous_imprecise_origins(): void
    {
        $raw = '[{"amount":12345678901234567890.123456789,"name":"a"},{"amount":999999999999999999.999999999,"name":"b"}]';
        $after = array_reverse(json_decode($raw, true, 512, JSON_THROW_ON_ERROR));
        $saved = SubmissionJsonPreserver::preserve(DB::connection(), $raw, json_encode($after, JSON_THROW_ON_ERROR));
        $this->assertStringContainsString('999999999999999999.999999999', $saved);
        $this->assertStringContainsString('12345678901234567890.123456789', $saved);
        $after[0]['name'] = 'Moved and edited';
        $this->expectException(ValidationException::class);
        SubmissionJsonPreserver::preserve(DB::connection(), $raw, json_encode($after, JSON_THROW_ON_ERROR));
    }

    public function test_pg_preserves_whole_decimals_without_accepting_rounded_integer_changes(): void
    {
        [, , , $row] = $this->responseFixture();
        DB::table('form_submissions')->where('id', $row->id)->update([
            'data' => '{"amount":12.00,"nested":[1.0],"label":"before"}',
        ]);
        $row->refresh();
        $before = $row->getRawOriginal('data');
        $row->update(['data' => ['amount' => 12, 'nested' => [1], 'label' => 'before']]);
        $this->assertSame($before, $row->fresh()->getRawOriginal('data'));
        $this->assertSame(1, $row->submission_revision);
        $row->update(['data' => ['amount' => 12, 'nested' => [1], 'label' => 'after']]);
        $this->assertStringContainsString('12.00', $row->fresh()->getRawOriginal('data'));
        $this->assertStringContainsString('[1.0]', $row->fresh()->getRawOriginal('data'));
        $this->assertSame(2, $row->submission_revision);
        $this->expectException(ValidationException::class);
        SubmissionJsonPreserver::preserve(
            DB::connection(),
            '{"amount":9007199254740993}',
            '{"amount":9007199254740992}',
        );
    }

    public function test_a_failed_transaction_rolls_back_revision_and_erasure_intents_together(): void
    {
        [$actor, , $form, $row] = $this->responseFixture();
        try {
            DB::transaction(function () use ($actor, $form, $row): void {
                $row->update(['data' => ['answer' => 'Temporary']]);
                app(DeleteFormSubmission::class)->deleteReviewed(
                    $actor,
                    $form,
                    $form->definition_revision,
                    [$row->id => $row->submission_revision],
                );
                throw new \RuntimeException('Owned rollback barrier.');
            });
        } catch (\RuntimeException $exception) {
            $this->assertSame('Owned rollback barrier.', $exception->getMessage());
        }
        $restored = FormSubmission::findOrFail($row->id);
        $this->assertSame(1, $restored->submission_revision);
        $this->assertSame('Original', $restored->data['answer']);
        $this->assertSame(0, DB::table('form_submission_file_deletions')
            ->where('path', 'like', 'forms/'.$form->id.'/submissions/%')->count());
    }
}
