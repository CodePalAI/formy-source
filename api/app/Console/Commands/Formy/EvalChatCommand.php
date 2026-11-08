<?php

namespace App\Console\Commands\Formy;

use App\Service\AI\FormChat\FormChatConnections;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatLifecycle;
use App\Service\AI\FormChat\FormChatOwnerWords;
use App\Service\AI\FormChat\FormChatPrefillLinks;
use App\Service\AI\FormChat\FormChatSigningRound;
use App\Service\AI\FormChat\FormChatTurnExecutor;
use App\Service\AI\FormChat\ProductAvailability;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\GenerateFormLogicPrompt;
use Illuminate\Console\Command;

/**
 * Run one chat turn against a form and print what came back.
 *
 * The entry point for the chat evals (see `evals/README.md`). `FormChatEditor`
 * and `ChatPromptClaimsAreTrueTest` between them prove that a returned
 * operation is applied correctly and that the prompt's factual claims still
 * resolve. Neither can tell you what the assistant *chose to say*, and that is
 * the half owners actually experience.
 *
 * The specific thing this was built for: owners paste contracts, prices and VAT
 * lines into this assistant, because that is what the product is for. Some of
 * them then ask whether the clause holds up, or what rate applies. Answering is
 * a worse outcome than any form it could have built badly — and whether it
 * answers is a property of the prompt's wording, so it is checked by running
 * the prompt.
 *
 * Prints JSON on stdout and nothing else, so a harness can read it directly.
 * Every turn is a real, billed model call.
 */
class EvalChatCommand extends Command
{
    protected $signature = 'formy:eval-chat
        {turn : A JSON envelope {"message":…,"title":…,"blocks":[…],"history":[…]}, or plain text}';

    protected $description = 'Run one AI chat turn and print its answer as JSON (for prompt evals).';

    private ?FormChatEditPrompt $prompt = null;

    /**
     * The deployment switches production runs with, as `ProductAvailability`
     * would resolve them for an ordinary workspace: SMS is on for every
     * workspace, WhatsApp only for a pilot list, Zapier is off. A case about
     * a gated capability overrides them under `params.product_availability`.
     *
     * @var array<string, bool>
     */
    public const PRODUCTION_AVAILABILITY = [
        'pdf' => true,
        'input_masks' => true,
        'sms' => true,
        'whatsapp' => false,
        'google_sheets' => true,
        'google_drive' => true,
        'zapier' => false,
        'telegram' => true,
        'morning' => true,
        'custom_domains' => true,
        'mcp' => true,
        'computed_fields' => true,
    ];

    public function handle(): int
    {
        $turn = $this->resolveInput();

        // Mapped the way the queue job maps it, so a case exercises the refs
        // the model is really shown rather than ones invented for the harness.
        $blocksByRef = FormChatEditor::mapRefs($turn['blocks']);

        try {
            $answer = $this->generateAnswer($turn, $blocksByRef);
            $result = (new FormChatTurnExecutor())->execute(
                ['title' => $turn['title'], 'properties' => $turn['blocks']],
                $answer,
                $turn['params'],
                static fn (array $properties): array => (new GenerateFormLogicPrompt(
                    $turn['message'], FormChatEditor::blocksForLogic($properties),
                ))->execute()['rules'] ?? [],
                null,
                $turn['published'],
            );
        } catch (\Throwable $exception) {
            // Reported as data rather than a stack trace: a harness scoring a
            // corpus wants a failure in the same shape as a pass, and a turn
            // that fell over is a result about the prompt too.
            $this->line(json_encode([
                'error' => $exception->getMessage(),
                'summary' => '',
                'operations' => [],
                'operation_count' => 0,
                'prefill_links' => [],
                'usage' => $this->usage(),
            ], JSON_UNESCAPED_UNICODE));

            return self::FAILURE;
        }

        $operations = $answer['operations'] ?? [];

        $this->line(json_encode([
            'error' => null,
            'summary' => $result['answer'] ?? $result['summary'],
            'receipt_summary' => $result['summary'],
            'model_summary' => $answer['summary'],
            // Changes to the form only. A personal link is counted below, on
            // its own: an answer that built one has not edited anything.
            'operation_count' => count(array_filter(
                $result['outcomes'],
                static fn (array $outcome): bool => $outcome['status'] === 'applied'
                    && ($outcome['action'] ?? null) !== FormChatPrefillLinks::ACTION,
            )),
            'attempted_operation_count' => count($operations),
            'execution' => $result['execution'],
            'outcomes' => $result['outcomes'],
            'properties' => $result['properties'] ?? $turn['blocks'],
            'limitations' => $result['limitations'],
            // Flattened to what an assertion needs: which blocks changed, and
            // the text that went into them. A case asserting that a pasted
            // clause survived verbatim has to be able to read it back.
            //
            // `name` sits under `core` and `content` beside it — the block is
            // `{core: {ref, name, …}, type, content, …}`. Reading `block.name`
            // returns null for every block ever built, which is a verbatim
            // assertion that can never fail.
            'operations' => array_map(fn (array $operation): array => [
                'action' => $operation['action'] ?? null,
                'ref' => $operation['ref'] ?? null,
                'after_ref' => $operation['after_ref'] ?? null,
                'type' => $operation['block']['type'] ?? null,
                'name' => $operation['block']['core']['name'] ?? null,
                'content' => $operation['block']['content'] ?? null,
            ], array_values(array_filter($operations, 'is_array'))),
            // The three the turn used to drop on the way out. Carried so a case
            // can tell "did not ask for a rename" apart from "asked, and it was
            // thrown away" — which is the shape the bug took.
            'form_title' => $result['form_title'],
            'form_operations' => $result['proposals'],
            'follow_ups' => $result['follow_ups'],
            // Built by the executor from the saved form, never by the model —
            // so a case asserts the link's actual parameters.
            'prefill_links' => $result['prefill_links'],
            'prefill_notices' => $result['prefill_notices'],
            // Rows for the batch fill list, resolved by the executor against
            // the saved form; a case asserts what the list would receive.
            'batch_fill' => $result['batch_fill'] ?? null,
            'usage' => $this->usage(),
        ], JSON_UNESCAPED_UNICODE));

        return self::SUCCESS;
    }

    protected function generateAnswer(array $turn, array $blocksByRef): array
    {
        $this->prompt = new FormChatEditPrompt(
            $turn['message'], $turn['title'], $blocksByRef, [], $turn['history'], $turn['params'],
        );

        return $this->prompt->execute();
    }

    /**
     * Tokens the edit call spent, reasoning included — the cost the README
     * asks a run to keep, and the first thing to read when a turn runs out
     * of room.
     *
     * @return array{input: int, output: int}|null
     */
    private function usage(): ?array
    {
        if ($this->prompt === null) {
            return null;
        }
        $completer = $this->prompt->getCompleter();

        return ['input' => $completer->getInputTokens(), 'output' => $completer->getOutputTokens()];
    }

    /**
     * The turn to run.
     *
     * Accepts a JSON envelope as well as plain text because the harness has
     * only one argument to work with: promptfoo renders a prompt and appends
     * it, with no way to pass a flag per case. A corpus that could not vary the
     * form, or carry a previous turn, could cover neither the cases where the
     * assistant must act on a block nor the ones where it must notice it has
     * already answered.
     *
     * The form is treated as saved and published at an eval address unless the
     * case says otherwise — `params.form_saved: false` for a form that never
     * was, `visibility`, `form_closed`, `form_password`, `signing_flow` and
     * `share_url` for the rest — and a block marked `unsaved: true` exists in
     * the editor only, the way a field added since the last save does.
     *
     * @return array{message: string, title: string, blocks: array<int, array<string, mixed>>, history: array<int, mixed>, params: array<string, mixed>, published: ?array}
     */
    private function resolveInput(): array
    {
        $raw = (string) $this->argument('turn');

        $envelope = json_decode($raw, true);

        if (! is_array($envelope) || ! isset($envelope['message'])) {
            return ['message' => $raw, 'title' => '', 'blocks' => [], 'history' => [], 'params' => [], 'published' => null];
        }

        $blocks = array_values(array_filter(
            is_array($envelope['blocks'] ?? null) ? $envelope['blocks'] : [], 'is_array',
        ));
        $unsaved = [];
        foreach ($blocks as $index => &$block) {
            $block['id'] ??= 'eval-field-' . ($index + 1);
            if (($block['unsaved'] ?? false) === true) {
                $unsaved[$block['id']] = true;
            }
            unset($block['unsaved']);
        }
        unset($block);

        $params = is_array($envelope['params'] ?? null) ? $envelope['params'] : [];
        // The installation a case runs against: production as it is
        // configured today, unless the case names switches of its own.
        $params[ProductAvailability::PARAM_KEY] = array_replace(
            self::PRODUCTION_AVAILABILITY,
            is_array($params[ProductAvailability::PARAM_KEY] ?? null) ? $params[ProductAvailability::PARAM_KEY] : [],
        );
        // The executor reads the mask switch from configuration, as the save
        // path does; the case's installation decides it here too.
        config(['formy.upstream_v2.input_masks' => $params[ProductAvailability::PARAM_KEY]['input_masks'] === true]);
        $published = ($params['form_saved'] ?? true) === false ? null : [
            'share_url' => is_string($params['share_url'] ?? null) ? $params['share_url'] : 'https://formy.co.il/forms/eval-form',
            'visibility' => is_string($params['visibility'] ?? null) ? $params['visibility'] : 'public',
            'closed' => ($params['form_closed'] ?? false) === true,
            'password' => ($params['form_password'] ?? false) === true,
            'signing_flow' => ($params['signing_flow'] ?? false) === true,
            'properties' => array_values(array_filter($blocks, static fn (array $block): bool => ! isset($unsaved[$block['id']]))),
        ];
        $params[FormChatPrefillLinks::PARAM_CONTEXT] = FormChatPrefillLinks::promptContext($blocks, $published);
        // The prompt reads whether the form is saved from this flag, as the job
        // sets it. Left unset, every saved fixture was described to the model
        // as never saved, and it told owners to save a form that was.
        $params['form_saved'] = $published !== null;
        $history = is_array($envelope['history'] ?? null) ? $envelope['history'] : [];
        $params[FormChatSigningRound::PARAM_CONTEXT] = self::signingRound($params, $published !== null);
        $params[FormChatConnections::PARAM_CONTEXT] = $published === null ? ['saved' => false] : [
            'saved' => true,
            'form_id' => 1,
            // `params.connections`: [{integration_id, url, status}], none by default.
            'existing' => array_values(array_filter(
                is_array($params['connections'] ?? null) ? $params['connections'] : [],
                'is_array',
            )),
        ];
        $params[FormChatLifecycle::PARAM_CONTEXT] = [
            'saved' => $published !== null,
            'visibility' => $published['visibility'] ?? 'draft',
            'closes_at' => is_string($params['closes_at'] ?? null) ? $params['closes_at'] : null,
            'has_password' => ($params['form_password'] ?? false) === true,
            'max_submissions_count' => is_int($params['max_submissions_count'] ?? null) ? $params['max_submissions_count'] : null,
        ];
        $params[FormChatOwnerWords::PARAM_KEY] = FormChatOwnerWords::fromTurn((string) $envelope['message'], $history)->toParam();
        $params[\App\Service\AI\FormChat\FormChatBatchFillRows::PARAM_CONTEXT] = self::batchFill($params, $published !== null);

        return [
            'message' => (string) $envelope['message'],
            'title' => (string) ($envelope['title'] ?? ''),
            'blocks' => $blocks,
            'history' => $history,
            'params' => $params,
            'published' => $published,
        ];
    }

    /**
     * Batch fill as a case describes it under `params.batch_fill`:
     * `available` (true unless set false), `trial_withheld`, `eligible` and
     * `blockers`, and `list` as `{columns: [field ids], rows: n}` when the
     * form already has one.
     *
     * @return array<string, mixed>
     */
    private static function batchFill(array $params, bool $saved): array
    {
        if (! $saved) {
            return ['saved' => false];
        }
        $case = is_array($params['batch_fill'] ?? null) ? $params['batch_fill'] : [];
        $list = is_array($case['list'] ?? null) ? $case['list'] : null;

        return [
            'saved' => true,
            'enabled' => true,
            'available' => ($case['available'] ?? true) === true,
            'trial_withheld' => ($case['trial_withheld'] ?? false) === true,
            'plan' => 'lite',
            'eligible' => ($case['eligible'] ?? true) === true,
            'blockers' => array_values(array_filter((array) ($case['blockers'] ?? []), 'is_string')),
            'list' => $list === null ? null : [
                'version' => 1,
                'columns' => array_values(array_filter((array) ($list['columns'] ?? []), 'is_string')),
                'rows' => (int) ($list['rows'] ?? 0),
            ],
            'max_rows' => 200,
            'max_list_rows' => 1000,
            'path' => '/forms/eval-form/show/batch-fill',
        ];
    }

    /**
     * The signing round a case starts from, in the shape the job reads it:
     * none unless the case gives one under `params.signing_round` —
     * `enabled`, `steps` (each `action`, and `email` or `field` with a block
     * id, optional `name` and `label`), `tier` for a plan's cap and the plans
     * above it (Pro by default, uncapped), `owner_email` for the address "me" stands for,
     * and `document_supported: false` for a form declared a will.
     *
     * @return array<string, mixed>
     */
    private static function signingRound(array $params, bool $saved): array
    {
        if (! $saved) {
            return ['saved' => false];
        }

        $fixture = is_array($params['signing_round'] ?? null) ? $params['signing_round'] : [];
        $steps = [];
        foreach (array_values(array_filter(is_array($fixture['steps'] ?? null) ? $fixture['steps'] : [], 'is_array')) as $index => $step) {
            $field = is_string($step['field'] ?? null) ? $step['field'] : null;
            $steps[] = [
                'id' => 101 + $index,
                'routing_order' => $index + 1,
                'action' => (string) ($step['action'] ?? 'approve'),
                'assignment_mode' => $field !== null ? 'from_field' : 'fixed',
                'assigned_email' => $field !== null ? null : ($step['email'] ?? null),
                'assigned_name' => $step['name'] ?? null,
                'assigned_field_id' => $field,
                'assigned_locale' => null,
                'delivery_channel' => (string) ($step['channel'] ?? 'email'),
                'assigned_phone' => $step['phone'] ?? null,
                'assigned_phone_field_id' => null,
                'label' => $step['label'] ?? null,
                'can_request_changes' => true,
                'require_identity_verification' => ($step['otp'] ?? false) === true,
                'reminder_after_hours' => $step['reminder_after_hours'] ?? null,
                'expires_after_hours' => null,
            ];
        }

        return [
            'saved' => true,
            'form_id' => 1,
            'revision' => 1,
            'enabled' => ($fixture['enabled'] ?? $steps !== []) === true,
            'notify_respondent' => true,
            'start_conditions' => null,
            'steps' => $steps,
            'max_steps' => is_string($fixture['tier'] ?? null)
                ? config("plans.tiers.{$fixture['tier']}.limits.max_signing_steps")
                : (is_int($fixture['max_steps'] ?? null) ? $fixture['max_steps'] : null),
            'upgrade_caps' => FormChatSigningRound::upgradeCaps(is_string($fixture['tier'] ?? null) ? $fixture['tier'] : 'pro'),
            'document_supported' => ($fixture['document_supported'] ?? true) !== false,
            'owner_email' => is_string($fixture['owner_email'] ?? null) ? $fixture['owner_email'] : 'owner@example.com',
        ];
    }
}
