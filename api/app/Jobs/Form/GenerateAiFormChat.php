<?php

namespace App\Jobs\Form;

use App\Jobs\Form\Concerns\MetersAiUsage;
use App\Jobs\Form\Concerns\RefundsFailedAiGeneration;
use App\Jobs\Form\Concerns\ReportsGeneratedCopyLanguage;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiFailure;
use App\Service\AI\FormChat\FormChatConnections;
use App\Service\AI\FormChat\FormChatDocumentImport;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatLifecycle;
use App\Service\AI\FormChat\FormChatNotificationApplier;
use App\Service\AI\FormChat\FormChatNotificationEditor;
use App\Service\AI\FormChat\FormChatNotificationReader;
use App\Service\AI\FormChat\FormChatOwnerWords;
use App\Service\AI\FormChat\FormChatBatchFillRows;
use App\Service\AI\FormChat\FormChatPrefillLinks;
use App\Service\AI\FormChat\FormChatResult;
use App\Service\AI\FormChat\FormChatSigningRound;
use App\Service\AI\FormChat\FormChatTurnExecutor;
use App\Service\AI\FormChat\ProductAvailability;
use App\Service\AI\FormChat\ProductKnowledge;
use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\GenerateFormLogicPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\OpenAi\InvalidStructuredResponseException;
use App\Service\Plans\PlanPolicy;
use Closure;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

/**
 * Formy: one turn of the conversational form editor.
 *
 * Answers with the form's *next* block list rather than a patch, because the
 * editor has to be able to swap the whole list in one store write and keep one
 * snapshot to roll back to. Working out the new list here — where the ref map,
 * the sanitizer and the field schemas already live — is what keeps the client
 * from having to reimplement any of it in JavaScript.
 */
class GenerateAiFormChat implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use MetersAiUsage;
    use RefundsFailedAiGeneration;
    use ReportsGeneratedCopyLanguage;
    use Queueable;
    use SerializesModels;

    /**
     * One model call over a form that already exists, so it lands far sooner
     * than whole-form generation's two calls — but a turn that asks for
     * conditional logic makes a second, and both still have to fit well inside
     * the worker's 60 second default, which would otherwise kill the job
     * mid-flight and leave the completion stuck on `processing` forever. The
     * client polls past this ceiling on purpose, so a job that hits it has time
     * to record the failure and the author gets a real message instead of a
     * generic timeout.
     *
     * Raised to match whole-form generation once a chat turn could carry the
     * same ten files and 40MB: at 120 the worker killed the job while the
     * provider was still reading the scans it had just been sent. A turn that
     * imports a whole attached form reads it the way generation does - a long
     * document in parts, side by side - and that reading gets whatever this
     * leaves after the turn's own call, less `IMPORT_RESERVE_SECONDS`.
     *
     * The client keeps polling past this, and the queue's `retry_after` must
     * stay above it, or a second worker picks the job up mid-read.
     */
    public $timeout = 900;

    /**
     * What an import leaves unspent for the rest of the turn: the logic call
     * (`GenerateFormLogicPrompt::REQUEST_TIMEOUT_SECONDS`), validating and
     * saving the result.
     */
    private const IMPORT_RESERVE_SECONDS = 210;

    /**
     * Never retried. A retry means paying for a second call against a turn the
     * author has already given up on, and the charge was taken when the request
     * was accepted — a reported failure is strictly better than a silent
     * duplicate spend.
     */
    public $tries = 1;

    /**
     * The turn's files, once `handle()` has moved them into retention. Held
     * here so every step of the turn reads the same copies.
     *
     * @var list<\App\Service\AI\AiAttachment>|null
     */
    private ?array $turnAttachments = null;

    /**
     * The turn's edit prompt once built, so a failure can be reported with its
     * size and budget alongside the job's own context.
     */
    protected ?FormChatEditPrompt $editPrompt = null;

    public function __construct(public AiFormCompletion $completion)
    {
    }

    public function handle()
    {
        $startedAt = microtime(true);
        $this->completion->update([
            'status' => AiFormCompletion::STATUS_PROCESSING,
        ]);
        $attachmentStore = app(AiAttachmentStore::class);
        $attachments = $this->turnAttachments = $attachmentStore->retain($this->attachments(), $this->completion);

        try {
            $context = $this->completion->context ?? [];
            $structure = is_array($context['form'] ?? null) ? $context['form'] : [];
            $properties = array_values(array_filter(
                is_array($structure['properties'] ?? null) ? $structure['properties'] : [],
                'is_array'
            ));

            $params = $this->completion->generation_params ?? [];
            $params['author_prompt'] = $this->completion->form_prompt;
            $workspaceId = $context['workspace_id'] ?? $this->completion->form?->workspace_id;
            $workspace = null;
            if ($workspaceId !== null) {
                $workspace = Workspace::findOrFail($workspaceId);
                $params[GeneratedFormCapabilities::PARAM_KEY] = GeneratedFormCapabilities::forWorkspace($workspace);
                $params['field_limit'] = PlanPolicy::workspaceLimit($workspace, 'fields_per_form');
                // The numeric allowances the product knowledge is gated on,
                // such as whether this plan includes any custom domain.
                $params[ProductKnowledge::PARAM_LIMITS] = array_intersect_key(
                    PlanPolicy::workspaceLimits($workspace),
                    array_flip(ProductKnowledge::limits()),
                );
            }
            // What this installation runs for this workspace — phone messages,
            // Morning, Drive — so the assistant never describes a channel that
            // delivers nothing here.
            $params[ProductAvailability::PARAM_KEY] = ProductAvailability::forWorkspace($workspace);
            // The cap applies where a form goes public; a draft saves at any
            // length. The saved form's own state wins over what the editor
            // sent, and a form not saved yet is a draft.
            $params['form_is_draft'] = ($this->completion->form?->visibility
                ?? ($structure['visibility'] ?? 'draft')) === 'draft';

            // A notification is a row hung off a saved form. Without one there
            // is nothing to hang it on, so the capability is withheld from the
            // schema rather than offered and then refused.
            $form = $this->completion->form;
            $params['form_saved'] = $form !== null;

            // A personal link opens the form as it is saved, so it is built
            // from that rather than from the editor's copy, which may hold
            // fields with no saved identifier yet.
            $publishedForm = $form !== null ? FormChatPrefillLinks::publishedForm($form) : null;
            $params[FormChatPrefillLinks::PARAM_CONTEXT] = FormChatPrefillLinks::promptContext($properties, $publishedForm);
            // Formy batch fill: whether rows can be prepared for this form's
            // list, and the list as it is saved.
            $params[FormChatBatchFillRows::PARAM_CONTEXT] = FormChatBatchFillRows::context($form, $workspace);

            // The round as it is saved, which is what a requested one is
            // compared against and what the owner's confirmation replaces;
            // and the owner's own words, the only place an address in it may
            // come from.
            $params[FormChatSigningRound::PARAM_CONTEXT] = FormChatSigningRound::context($form, $workspace, $this->completion->user);
            // The connections it already has, so the same address is not
            // offered twice, and whether it is published, closed or locked.
            $params[FormChatConnections::PARAM_CONTEXT] = FormChatConnections::context($form);
            $params[FormChatLifecycle::PARAM_CONTEXT] = FormChatLifecycle::context($form);
            $params[FormChatOwnerWords::PARAM_KEY] = FormChatOwnerWords::fromTurn(
                (string) $this->completion->form_prompt,
                is_array($context['history'] ?? null) ? $context['history'] : [],
            )->toParam();

            $answer = $this->generateEdit($structure, $properties, $context, $params);

            $import = null;
            if (($answer['intent'] ?? null) === 'edit' && is_array($answer['document_import'] ?? null) && $attachments !== []) {
                $import = $this->importDocument($answer, $structure, $properties, $params, $attachments, $startedAt);
                $answer = $import['answer'];
            }

            $result = (new FormChatTurnExecutor())->execute(
                array_replace($structure, ['properties' => $properties]),
                $answer,
                $params,
                fn (array $current): array => $this->generateLogic($current),
                $this->notificationApplier($form, $context, $params),
                $publishedForm,
                $form,
            );

            if ($import !== null) {
                $result['document_import'] = FormChatDocumentImport::receipt(
                    $result,
                    $properties,
                    $answer['operations'] ?? [],
                    is_int($params['field_limit'] ?? null) ? $params['field_limit'] : null,
                    $import['report'],
                );
            }
            if ($result['proposals'] === [] && FormChatResult::failedExecution($result['execution'])) {
                $this->refundFailedGeneration();
            } else {
                // A personal link is work the owner asked for and takes away,
                // so a turn that prepared one is a turn like any edit — one
                // charge however many recipients it covered.
                $delivered = $result['prefill_links'] !== [];
                // Rows prepared for the batch fill list are taken away the same
                // way, on a card the owner confirms: one charge however many rows.
                $delivered = $delivered || ($result['batch_fill'] ?? null) !== null;
                $this->refundIfNothingHappened(
                    $result['properties'] !== null || $result['form_title'] !== null
                    || $result['settings'] !== [] || $result['notifications'] !== [] || $delivered
                        ? [...$result['changes'], ...($delivered ? [['type' => FormChatPrefillLinks::ACTION]] : [])]
                        : [],
                    $result['proposals'],
                );
            }

            Log::info('AI form chat execution evaluated', [
                'completion_id' => $this->completion->id,
                'form_id' => $this->completion->form_id,
                'execution' => $result['execution'],
            ]);

            $this->completion->update([
                'status' => AiFormCompletion::STATUS_COMPLETED,
                'result' => $result,
            ]);
            AiFailure::recovered();
        } catch (\Exception $e) {
            $this->onError($e);
        } finally {
            // A failed turn keeps its files (onError returns them to staging).
            if (! AiAttachmentStore::retentionEnabled()
                && $this->completion->status !== AiFormCompletion::STATUS_FAILED) {
                $attachmentStore->forget($attachments);
            }
        }
    }

    protected function generateEdit(array $structure, array $properties, array $context, array $params): array
    {
        $attachments = $this->turnAttachments ?? $this->attachments();
        $blocksByRef = FormChatEditor::mapRefs($properties);
        $prompt = $this->editPrompt = new FormChatEditPrompt(
            $this->completion->form_prompt,
            (string) ($structure['title'] ?? ''),
            $blocksByRef,
            FormChatEditor::refsForIds($blocksByRef, $context['focus_field_ids'] ?? []),
            is_array($context['history'] ?? null) ? $context['history'] : [],
            $params,
            is_array($structure['settings'] ?? null) ? $structure['settings'] : [],
            FormChatNotificationReader::current($this->completion->form),
            $attachments,
        );

        $answer = $prompt->execute();

        if ($prompt->recoveredFrom() !== null) {
            // Below error on purpose: the owner got their edit. Kept so a rise
            // in turns that need a second attempt is visible before it turns
            // into failures.
            Log::warning('AI form chat edit recovered after running out of room', array_merge([
                'completion_id' => $this->completion->id,
                'form_id' => $this->completion->form_id,
            ], $prompt->diagnostics()));
        }

        $this->reportDroppedCopy($prompt->droppedCopy());
        $this->reportUntranslatedCopy($prompt->untranslatedCopy());

        return $answer;
    }

    /**
     * Read the files the answer asked to import and add their questions.
     *
     * The chat model decides that the author wants the attached form brought
     * in, and where; reading it is left to the document reader, which covers a
     * long file in parts instead of stopping where one answer runs out. What it
     * reads joins the answer as `add` operations, so the editor places,
     * sanitizes and validates them like any other. Whatever could not be read
     * is said in the turn's limitations, page by page.
     *
     * @param  list<\App\Service\AI\AiAttachment>  $attachments
     * @return array{answer: array, report: ?array}
     */
    protected function importDocument(array $answer, array $structure, array $properties, array $params, array $attachments, float $startedAt): array
    {
        $request = $answer['document_import'];
        $files = $request['attachments'] === []
            ? $attachments
            : array_values(array_filter(array_map(
                static fn (int $index) => $attachments[$index - 1] ?? null,
                $request['attachments'],
            )));
        $answer['operations'] = is_array($answer['operations'] ?? null) ? $answer['operations'] : [];
        $answer['limitations'] = is_array($answer['limitations'] ?? null) ? $answer['limitations'] : [];

        if ($files === []) {
            return ['answer' => $answer, 'report' => null];
        }

        $blocksByRef = FormChatEditor::mapRefs($properties);
        $prompt = $this->transcriptionPrompt($params, $files)
            ->setReadingBudget((int) floor($this->timeout - (microtime(true) - $startedAt)) - self::IMPORT_RESERVE_SECONDS);

        try {
            $transcription = $prompt->transcribe(FormChatDocumentImport::takenRefs($blocksByRef, $answer['operations']));

            $dropped = [];
            $guarded = HebrewUserCopyGuard::repair(['properties' => $transcription['properties']], $dropped);
            $this->reportDroppedCopy($dropped);
            $this->reportUntranslatedCopy(HebrewUserCopyGuard::untranslatedSubstantiveCopy($guarded));
            HebrewUserCopyGuard::assertSpeaksHebrew($guarded);
        } catch (\Exception $e) {
            Log::warning('AI form chat document import failed', array_merge([
                'completion_id' => $this->completion->id,
                'form_id' => $this->completion->form_id,
                'attachments' => count($files),
                'exception_class' => $e::class,
            ], $this->aiFailureContext($e)));

            // The organisation's AI pool refusing the document's pages is said
            // as the pool's own refusal, as the read and generate jobs do.
            array_unshift(
                $answer['limitations'],
                AiFailure::enterpriseQuotaRefusal($e)?->getMessage() ?? trans('messages.ai_form_chat.import_failed'),
            );

            return ['answer' => $answer, 'report' => null];
        }

        $operations = FormChatDocumentImport::operations(
            $guarded['properties'] ?? [],
            $request['after_ref'],
            $blocksByRef,
            GeneratedFormCapabilities::fromParams($params)->blockedFieldFlags(),
            $answer['operations'],
        );
        $report = $prompt->importReport();
        $gaps = FormChatDocumentImport::gapLimitations($report);

        if ($operations === []) {
            $gaps[] = trans('messages.ai_form_chat.import_empty');
        }

        $answer['operations'] = [...$answer['operations'], ...$operations];
        $answer['limitations'] = [...$gaps, ...$answer['limitations']];
        $answer['form_title'] ??= FormChatDocumentImport::titleFor($transcription['title'], (string) ($structure['title'] ?? ''));

        Log::info('AI form chat document imported', [
            'completion_id' => $this->completion->id,
            'form_id' => $this->completion->form_id,
            'attachments' => count($files),
            'blocks' => count($operations),
            'pages_read' => $report['pages_read'] ?? null,
            'pages_total' => $report['pages_total'] ?? null,
        ]);

        return ['answer' => $answer, 'report' => $report];
    }

    /**
     * The reader for an import: the same prompt that builds a form from an
     * upload, given the author's message so a request like "only the medical
     * section" still narrows it. The plan's field cap is left out, because the
     * author sees the count before they save.
     *
     * @param  list<\App\Service\AI\AiAttachment>  $attachments
     */
    protected function transcriptionPrompt(array $params, array $attachments): GenerateFormPrompt
    {
        $readerParams = array_diff_key($params, ['field_limit' => true, 'form_saved' => true]);
        $message = (string) ($this->completion->form_prompt ?? '');

        return new GenerateFormPrompt($message, $readerParams, $attachments, $message);
    }

    /**
     * The files attached to this turn, recovered from the completion.
     *
     * Metadata travels through the queue; the bytes stay in staging and are
     * read once, when the prompt needs them.
     *
     * @return list<\App\Service\AI\AiAttachment>
     */
    private function attachments(): array
    {
        $staged = $this->completion->context['attachments'] ?? [];

        if (! is_array($staged)) {
            return [];
        }

        $attachments = [];

        foreach ($staged as $item) {
            if (! is_array($item)) {
                continue;
            }

            $attachment = \App\Service\AI\AiAttachment::fromArray($item);

            // A missing file is skipped rather than fatal: the owner asked for
            // an edit, and refusing it because one upload expired answers a
            // question they did not ask.
            if ($attachment->path !== '' && $attachment->exists()) {
                $attachments[] = $attachment;
            }
        }

        return $attachments;
    }

    /**
     * The closure that carries out a turn's notification work, or null when
     * there is nothing to carry it out against.
     *
     * Built here rather than inside the executor because it is the only part of
     * a turn that writes to the database, and the executor is shared with the
     * behavioral evals, which have no database behind them. Keeping Eloquent on
     * this side of the seam is what lets the same execution path run in both.
     *
     * The acting user is the one whose address an unqualified "notify me"
     * resolves to — the person who typed the request, not the form's original
     * creator, because a workspace teammate asking to be notified means
     * themselves.
     */
    protected function notificationApplier(?Form $form, array $context, array $params): ?\Closure
    {
        $user = $this->completion->user;

        if ($form === null || $user === null) {
            return null;
        }

        $editor = new FormChatNotificationEditor(
            $this->completion->form_prompt,
            is_array($context['history'] ?? null) ? $context['history'] : [],
        );
        $applier = new FormChatNotificationApplier($form, $user);

        return function (array $operations, array $idByRef, array $blocksById) use ($editor, $applier, $params): array {
            $resolved = $editor->resolve($operations, $idByRef, $blocksById, $params);
            $applied = $applier->apply($resolved['intents']);

            return [
                'changes' => $applied['changes'],
                'outcomes' => array_merge($resolved['outcomes'], $applied['outcomes']),
            ];
        };
    }

    protected function generateLogic(array $properties): array
    {
        return (new GenerateFormLogicPrompt(
            $this->completion->form_prompt,
            FormChatEditor::blocksForLogic($properties),
        ))->execute()['rules'] ?? [];
    }

    public function failed(\Throwable $exception): void
    {
        $this->onError($exception);
    }

    private function onError(\Throwable $e)
    {
        $this->refundFailedGeneration();
        $code = AiFailure::code($e);
        AiFailure::note($e, $code);

        $tooLarge = $code === AiFailure::FAILED
            && $e instanceof InvalidStructuredResponseException
            && $e->finishReason === 'length';

        // The only report of a failed turn: the prompt leaves it to this line,
        // so one failure is one Sentry issue carrying both sides of it.
        Log::error('AI form chat edit failed', array_merge(
            [
                'completion_id' => $this->completion->id,
                'form_id' => $this->completion->form_id,
                'exception_class' => $e::class,
                'error_code' => $code,
            ],
            $this->editPrompt?->diagnostics() ?? [],
            $this->aiFailureContext($e),
            $tooLarge ? ['reason' => 'too_large_for_one_turn'] : [],
        ));

        app(AiAttachmentStore::class)->returnToStaging($this->completion);

        $this->completion->update([
            'status' => AiFormCompletion::STATUS_FAILED,
            'error' => match (true) {
                // Ran out of room twice, the second time at the lowest effort
                // and with twice the room to answer: the request is bigger than
                // one turn holds, and "try again in a moment" would send the
                // owner back to fail the same way. The editor puts their
                // message back in the box, so splitting it costs no retyping.
                $tooLarge => trans('messages.ai_form_chat.too_large'),
                $code === AiFailure::FAILED => trans('messages.ai_form_chat.failed'),
                default => AiFailure::message($code),
            },
            'error_code' => $code,
        ]);
    }
}
