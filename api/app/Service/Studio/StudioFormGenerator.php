<?php

namespace App\Service\Studio;

use App\Exceptions\PlanLimitException;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioGeneratedForm;
use App\Models\Studio\StudioTemplate;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\Prompts\Studio\EditStudioFormSpecPrompt;
use App\Service\AI\Prompts\Studio\GenerateStudioFormSpecPrompt;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Studio\Engine\DocsEngineException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * R2: a new form from a template and a conversation.
 *
 * The first turn: the model turns the request into a whole form spec. Every
 * turn after it: the model says what the latest message changes, as ops on
 * the ids of the spec's sections and fields, and code applies them, so what
 * nobody asked to change stays exactly as it was; code says what changed.
 * Code bounds the spec (field types, counts, the organisation's form-code
 * prefix); the engine renders it as DOCX and PDF in the template, with page
 * images for the live preview, and its warnings are kept with the files.
 * Saving puts both files in the library as a linked pair.
 */
class StudioFormGenerator
{
    private const MAX_SECTIONS = 12;

    private const MAX_ROWS = 30;

    private const MAX_FIELDS_PER_ROW = 4;

    public function __construct(
        private StudioCompleterFactory $completers,
        private StudioTemplateRenderer $renderer,
        private StudioStorage $storage,
        private StudioUploader $uploader,
    ) {
    }

    /**
     * One turn. A message sent again (same `turn_id`, after "ביטול") is
     * answered from the turn it was; a follow-up written against a revision
     * the form has moved past, or sent while another turn is still being
     * worked, changes nothing and says so (`conflict`). The turn is claimed
     * and completed under the row's lock, and completes only on the revision
     * it read, so two calls never both apply their ops.
     *
     * @param  list<array{role: string, content: string}>  $messages
     * @return array{form: StudioGeneratedForm, reply_he: ?string, error: ?string, conflict: ?string, replayed: bool}
     */
    public function generate(Workspace $workspace, User $user, StudioTemplate $template, ?StudioGeneratedForm $form, array $messages, ?string $turnId = null, ?int $baseRevision = null): array
    {
        $deadline = microtime(true) + (int) config('studio.generate.budget_seconds', 100);
        // A first message sent again: the form its first sending made.
        $form ??= $turnId === null ? null : $this->formOfTurn($workspace, $turnId);

        $usage = app(StudioAiUsage::class);
        $created = $form === null;
        if ($created) {
            // Refused before anything is kept: no empty form is left behind a message AI could not take.
            $usage->assertAvailable($workspace);
            $form = StudioGeneratedForm::create([
                'workspace_id' => $workspace->id,
                'template_id' => $template->id,
                'status' => StudioGeneratedForm::STATUS_GENERATING,
                'created_by' => $user->id,
                'revision' => 0,
                'turns' => self::withTurn(null, $turnId, ['status' => 'running']),
            ]);
        } else {
            $claimed = DB::transaction(function () use ($form, $template, $turnId, $baseRevision) {
                $locked = StudioGeneratedForm::query()->lockForUpdate()->findOrFail($form->id);
                if (($settled = $this->settled($locked, $turnId, $baseRevision)) !== null) {
                    return $settled;
                }
                $locked->forceFill([
                    'status' => StudioGeneratedForm::STATUS_GENERATING,
                    'template_id' => $template->id,
                    'turns' => self::withTurn($locked->turns, $turnId, ['status' => 'running']),
                ])->save();

                return $locked;
            });
            if (is_array($claimed)) {
                return $claimed;
            }
            $form = $claimed;
        }
        $revision = (int) $form->revision;

        $settings = $this->settings($template);
        $previous = is_array($form->spec) && ($form->spec['sections'] ?? []) !== [] ? $this->normalize($form->spec, $settings) : null;
        $editing = $previous !== null && (end($messages)['role'] ?? null) === 'user';
        $prompt = $editing
            ? new EditStudioFormSpecPrompt($settings, $messages, StudioFormSpec::describe($previous))
            : new GenerateStudioFormSpecPrompt($settings, $messages);

        // The message that makes the form is a new form; each one after it, a follow-up.
        try {
            $charge = $usage->chargeAttempt(
                $workspace,
                $user,
                $previous === null ? EnterpriseAiQuota::OP_STUDIO_GENERATE_FIRST : EnterpriseAiQuota::OP_STUDIO_GENERATE_FOLLOWUP,
                StudioAiUsage::generateKey($form->id, $turnId ?? 'r' . $revision),
                ['source_type' => 'studio_generated_form', 'source_id' => $form->id, 'meta' => ['turn_id' => $turnId, 'revision' => $revision]],
            );
        } catch (PlanLimitException $refused) {
            $this->release($form, $turnId, $created, $previous !== null);

            throw $refused;
        }
        $chargeKey = $charge?->idempotency_key;

        StudioAudit::record(StudioAudit::CHAT_ASKED, $workspace->id, $user, $form, [
            'surface' => 'new_form',
            'generated_form_id' => $form->id,
            'turn_id' => $turnId,
            'length' => mb_strlen((string) (collect($messages)->last(static fn (array $message) => $message['role'] === 'user')['content'] ?? '')),
        ]);

        $started = microtime(true);

        try {
            [$answer, $completer] = $this->ask($prompt, $editing ? 'edit' : 'make', $form->id, $deadline);
        } catch (\Throwable $exception) {
            Log::warning('Studio form spec failed', ['generated_form_id' => $form->id, 'error' => $exception->getMessage()]);
            if ($chargeKey !== null) {
                $usage->refund($chargeKey, 'model_failed');
            }
            $failed = trans('studio.generate.failed', [], 'he');
            // Nothing applied: the form stays as it was, and the same message may be sent again.
            $form = DB::transaction(function () use ($form, $previous, $revision, $turnId, $failed) {
                $locked = StudioGeneratedForm::query()->lockForUpdate()->findOrFail($form->id);
                $locked->forceFill(['turns' => self::withoutTurn($locked->turns, $turnId)]
                    + ((int) $locked->revision === $revision
                        ? ['status' => $previous === null ? StudioGeneratedForm::STATUS_FAILED : StudioGeneratedForm::STATUS_READY, 'error' => $failed]
                        : []))->save();

                return $locked;
            });

            return ['form' => $form, 'reply_he' => $failed, 'error' => $failed, 'conflict' => null, 'replayed' => false];
        }

        $changed = true;
        if ($editing) {
            $question = StudioChat::grounded(trim((string) ($answer['question_he'] ?? '')), implode("\n", array_column($messages, 'content')));
            $ops = array_values(array_filter((array) ($answer['ops'] ?? []), 'is_array'));
            if ($ops === [] && $question !== null && $question !== '') {
                [$spec, $reply, $changed] = [$previous, Str::limit($question, 600, ''), false];
            } else {
                $applied = StudioFormSpec::apply($previous, $ops);
                $spec = $this->normalize($applied['spec'], $settings);
                $reply = StudioFormSpec::reply($applied['done'], $applied['skipped']);
                $changed = $applied['done'] !== [];
            }
        } else {
            $spec = $this->normalize((array) ($answer['spec'] ?? []), $settings);
            // The model's words when they hold no number the person did not give, else code's.
            $reply = (StudioChat::grounded(Str::limit(trim((string) ($answer['reply_he'] ?? '')), 600, ''), implode("\n", array_column($messages, 'content'))) ?: null)
                ?? StudioHebrew::trans('studio.generate.made', ['title' => $spec['title'], 'count' => count($spec['sections'])], count($spec['sections']));
        }
        // Lists of days as the organisation works them, in what this turn made.
        if ($changed) {
            $spec = self::workingWeek($spec, $editing ? $previous : null, implode("\n", array_column(array_filter($messages, static fn (array $message) => $message['role'] === 'user'), 'content')));
        }

        $turn = [
            'kind' => $editing ? 'ops' : 'spec',
            'turn_id' => $turnId,
            'model' => $prompt->model(),
            'prompt_sha256' => hash('sha256', ($editing ? EditStudioFormSpecPrompt::SYSTEM_MESSAGE : GenerateStudioFormSpecPrompt::SYSTEM_MESSAGE) . "\n" . $prompt->renderedPrompt()),
            'raw_response' => json_encode($answer, JSON_UNESCAPED_UNICODE),
            'input_tokens' => $completer->getInputTokens(),
            'output_tokens' => $completer->getOutputTokens(),
            'model_ms' => (int) round((microtime(true) - $started) * 1000),
            'at' => now()->toIso8601String(),
        ];

        $error = null;
        // Nothing changed: the files of the turn before still show the form.
        $files = $changed ? null : $form->files;

        if ($changed) {
            try {
                $files = $this->render($workspace, $form, $template, $spec, $deadline);
            } catch (DocsEngineException $exception) {
                $error = $exception->userMessage();
            }
        }

        $result = DB::transaction(function () use ($form, $revision, $turnId, $turn, $spec, $messages, $reply, $files, $error) {
            $locked = StudioGeneratedForm::query()->lockForUpdate()->findOrFail($form->id);

            // Another call completed a turn meanwhile: this one applies nothing.
            if ((int) $locked->revision !== $revision) {
                $locked->forceFill(['turns' => self::withTurn($locked->turns, $turnId, ['status' => 'conflict'])])->save();

                return $this->conflict($locked, 'stale');
            }

            $locked->forceFill([
                'spec' => $spec,
                'chat' => array_merge($messages, $reply !== '' ? [['role' => 'assistant', 'content' => $reply]] : []),
                'files' => $files,
                'status' => $files === null ? StudioGeneratedForm::STATUS_FAILED : StudioGeneratedForm::STATUS_READY,
                'error' => $error,
                'llm_trace' => array_merge((array) $locked->llm_trace, ['turns' => [...(array) ($locked->llm_trace['turns'] ?? []), $turn]]),
                'revision' => $revision + 1,
                'turns' => self::withTurn($locked->turns, $turnId, ['status' => 'done', 'revision' => $revision + 1, 'reply_he' => $reply, 'error' => $error]),
            ])->save();

            return ['form' => $locked, 'reply_he' => $reply, 'error' => $error, 'conflict' => null, 'replayed' => false];
        });

        // Nothing of this turn was applied: it is given back.
        if ($result['conflict'] !== null && $chargeKey !== null) {
            $usage->refund($chargeKey, 'conflict');
        }

        return $result;
    }

    /**
     * Undo a claimed turn the contract's AI refused: a form made for it is
     * removed, and a form it was claimed on is left as it was.
     */
    private function release(StudioGeneratedForm $form, ?string $turnId, bool $created, bool $made): void
    {
        if ($created) {
            $form->delete();

            return;
        }

        DB::transaction(function () use ($form, $turnId, $made) {
            $locked = StudioGeneratedForm::query()->lockForUpdate()->findOrFail($form->id);
            $locked->forceFill([
                'turns' => self::withoutTurn($locked->turns, $turnId),
                'status' => $made ? StudioGeneratedForm::STATUS_READY : StudioGeneratedForm::STATUS_FAILED,
            ])->save();
        });
    }

    /**
     * "ניסיון נוסף" after a layout failure: the stored spec rendered again,
     * with no model call. The revision stays; a turn that completed
     * meanwhile wins, and this render is dropped.
     *
     * @return array{form: StudioGeneratedForm, reply_he: ?string, error: ?string, conflict: ?string, replayed: bool}
     */
    public function rerender(Workspace $workspace, StudioGeneratedForm $form, ?int $baseRevision = null): array
    {
        if (($settled = $this->settled($form, null, $baseRevision)) !== null) {
            return $settled;
        }

        $template = $form->template;
        $spec = is_array($form->spec) ? $form->spec : [];
        abort_if($template === null || ($spec['sections'] ?? []) === [], 422, trans('studio.generate.nothing_to_render'));
        abort_if($template->statusName() === StudioTemplate::STATUS_ANALYZING, 409, trans('studio.template.analyzing'));
        if ($template->isWord()) {
            app(StudioTemplates::class)->assertWordTemplates();
            app(StudioTemplates::class)->assertPlaceMarked($template);
        }

        $revision = (int) $form->revision;
        $files = null;
        $error = null;
        try {
            $files = $this->render($workspace, $form, $template, $spec, microtime(true) + (int) config('studio.generate.budget_seconds', 100));
        } catch (DocsEngineException $exception) {
            $error = $exception->userMessage();
        }

        return DB::transaction(function () use ($form, $revision, $files, $error) {
            $locked = StudioGeneratedForm::query()->lockForUpdate()->findOrFail($form->id);
            if ((int) $locked->revision !== $revision) {
                return $this->conflict($locked, 'stale');
            }

            $locked->forceFill($files !== null
                ? ['files' => $files, 'status' => StudioGeneratedForm::STATUS_READY, 'error' => null]
                : ['status' => empty($locked->files['docx']) ? StudioGeneratedForm::STATUS_FAILED : StudioGeneratedForm::STATUS_READY, 'error' => $error])->save();

            return ['form' => $locked, 'reply_he' => null, 'error' => $error, 'conflict' => null, 'replayed' => false];
        });
    }

    /**
     * The model's answer for a turn, waited for a set time per attempt
     * (`studio.generate.timeouts`): a call the connection stalled on is asked
     * once more, on a fresh connection - the HTTP call only, the turn the same.
     *
     * @return array{0: array<string, mixed>, 1: \App\Service\OpenAi\GptCompleter}
     */
    private function ask(\App\Service\AI\Prompts\Prompt $prompt, string $kind, string $formId, float $deadline): array
    {
        $waits = array_values(array_filter(array_map('intval', (array) config("studio.generate.timeouts.{$kind}", [])), static fn (int $seconds) => $seconds > 0));
        $attempts = max(1, count($waits));
        // What the turn has left for the model, after room to render.
        $left = static fn () => (int) floor($deadline - microtime(true)) - self::RENDER_RESERVE_SECONDS;

        for ($attempt = 1; ; $attempt++) {
            $prompt->setGptCompleter($completer = $this->completers->make($prompt->model()));
            $limit = min($waits[$attempt - 1] ?? PHP_INT_MAX, max(1, $left()));
            $completer->capRequestTimeout($limit);
            $started = microtime(true);

            try {
                return [(array) $prompt->execute(), $completer];
            } catch (\Throwable $exception) {
                $stalled = StudioChat::stalled($exception);
                $retry = $stalled && $attempt < $attempts && $left() >= self::RENDER_RESERVE_SECONDS;
                if ($stalled) {
                    Log::warning('Studio model call stalled', [
                        'call' => "generate_{$kind}",
                        'attempt' => $attempt,
                        'of' => $attempts,
                        'elapsed_ms' => (int) round((microtime(true) - $started) * 1000),
                        'timeout_s' => $limit,
                        'request_id' => StudioChat::requestId($exception),
                        'error' => $exception::class,
                        'generated_form_id' => $formId,
                        'retry' => $retry,
                    ]);
                }
                if (! $retry) {
                    throw $exception;
                }
            }
        }
    }

    /** Seconds a rendering is given at the least, kept back from the model's wait. */
    private const RENDER_RESERVE_SECONDS = 10;

    /** How long a turn may be worked before it is taken for dead, and the message may be sent again. */
    private const RUNNING_SECONDS = 180;

    /** The most turns a form remembers by id. */
    private const MAX_TURNS = 50;

    /**
     * What a call on this form answers without working a turn: a message
     * already answered (its stored outcome), one still being worked or a
     * form busy with another (`in_progress`), or a follow-up written against
     * a revision the form has moved past (`stale`). Null to go ahead.
     *
     * @return array{form: StudioGeneratedForm, reply_he: ?string, error: ?string, conflict: ?string, replayed: bool}|null
     */
    private function settled(StudioGeneratedForm $form, ?string $turnId, ?int $baseRevision): ?array
    {
        $turns = (array) ($form->turns ?? []);
        $mine = $turnId === null ? null : ($turns[$turnId] ?? null);

        if (is_array($mine)) {
            switch ($mine['status'] ?? null) {
                case 'done':
                    return ['form' => $form, 'reply_he' => $mine['reply_he'] ?? null, 'error' => $mine['error'] ?? null, 'conflict' => null, 'replayed' => true];
                case 'conflict':
                    return $this->conflict($form, 'stale');
                case 'running':
                    if (self::alive($mine)) {
                        return $this->conflict($form, 'in_progress');
                    }
            }
        }

        foreach ($turns as $id => $turn) {
            if ($id !== $turnId && is_array($turn) && ($turn['status'] ?? null) === 'running' && self::alive($turn)) {
                return $this->conflict($form, 'in_progress');
            }
        }

        if ($baseRevision !== null && $baseRevision !== (int) $form->revision) {
            return $this->conflict($form, 'stale');
        }

        return null;
    }

    /**
     * @return array{form: StudioGeneratedForm, reply_he: ?string, error: ?string, conflict: string, replayed: bool}
     */
    private function conflict(StudioGeneratedForm $form, string $kind): array
    {
        $last = collect((array) ($form->chat ?? []))->last(static fn ($message) => is_array($message) && ($message['role'] ?? null) === 'assistant');

        return ['form' => $form, 'reply_he' => is_array($last) ? (string) ($last['content'] ?? '') : null, 'error' => null, 'conflict' => $kind, 'replayed' => false];
    }

    private static function alive(array $turn): bool
    {
        $at = isset($turn['at']) ? strtotime((string) $turn['at']) : false;

        return $at !== false && time() - $at < self::RUNNING_SECONDS;
    }

    /**
     * @param  array<string, mixed>|null  $turns
     * @param  array<string, mixed>  $state
     * @return array<string, mixed>|null
     */
    private static function withTurn(?array $turns, ?string $turnId, array $state): ?array
    {
        if ($turnId === null) {
            return $turns;
        }
        $turns = (array) $turns;
        unset($turns[$turnId]);
        $turns[$turnId] = $state + ['at' => now()->toIso8601String()];

        return array_slice($turns, -self::MAX_TURNS, null, true);
    }

    /**
     * @param  array<string, mixed>|null  $turns
     * @return array<string, mixed>|null
     */
    private static function withoutTurn(?array $turns, ?string $turnId): ?array
    {
        if ($turnId === null || $turns === null) {
            return $turns;
        }
        unset($turns[$turnId]);

        return $turns === [] ? null : $turns;
    }

    /** The form a message with this id was first sent to, in the last day. */
    private function formOfTurn(Workspace $workspace, string $turnId): ?StudioGeneratedForm
    {
        return StudioGeneratedForm::forWorkspace($workspace)
            ->where('created_at', '>=', now()->subDay())
            ->whereNotNull('turns')
            // A uuid has no LIKE wildcards; the cast reads jsonb (Postgres) and text (SQLite) alike.
            ->whereRaw('CAST(turns AS TEXT) LIKE ?', ['%"' . $turnId . '"%'])
            ->latest()
            ->first();
    }

    /**
     * Put the generated DOCX and PDF in the library as a linked pair.
     *
     * @return array{document: StudioDocument, paired: ?StudioDocument}
     */
    public function save(Workspace $workspace, User $user, StudioGeneratedForm $form, ?string $folder): array
    {
        $files = (array) ($form->files ?? []);
        $title = (string) ($form->spec['title'] ?? trans('studio.generate.default_title', [], 'he'));
        // Named by form code rather than title, so the title is the person's
        // and inspection never mistakes it for a placeholder to replace.
        $code = trim((string) preg_replace('/[\/\\\\:*?"<>|\s]+/u', '-', (string) ($form->spec['form_code'] ?? '')), '-');
        $name = $code !== '' ? $code : 'form-' . now()->format('Ymd-His');

        $docx = $this->uploader->storeContents($workspace, $user, $this->storage->get($files['docx']), $name . '.docx', $folder, $title);
        $pdf = isset($files['pdf']) && $this->storage->exists($files['pdf'])
            ? $this->uploader->storeContents($workspace, $user, $this->storage->get($files['pdf']), $name . '.pdf', $folder, $title)
            : [];

        $document = $docx['document'] ?? null;
        abort_if($document === null, 422, $docx['message'] ?? trans('studio.generate.failed'));
        $paired = $pdf['document'] ?? null;

        if ($paired !== null) {
            DB::transaction(function () use ($document, $paired) {
                $document->forceFill(['paired_document_id' => $paired->id])->save();
                $paired->forceFill(['paired_document_id' => $document->id])->save();
            });
        }

        $form->forceFill(['document_id' => $document->id])->save();

        return ['document' => $document->fresh(['currentVersion']), 'paired' => $paired?->fresh(['currentVersion'])];
    }

    /**
     * @return array<string, mixed>|null
     */
    private function render(Workspace $workspace, StudioGeneratedForm $form, StudioTemplate $template, array $spec, ?float $deadline = null): ?array
    {
        // What is left of the turn, never less than a rendering takes at its quickest.
        $timeout = $deadline === null ? null : max(self::RENDER_RESERVE_SECONDS, (int) floor($deadline - microtime(true)));
        $response = $this->renderer->generate($template, $spec, $timeout);

        $docx = $this->decode($response['docx_b64'] ?? null);
        $pdf = $this->decode($response['pdf_b64'] ?? null);

        if ($docx === null) {
            throw DocsEngineException::invalidResponse('generate', 'no DOCX in the answer');
        }

        // Each rendering in a folder of its own: a call that loses the race
        // to complete its turn never overwrites the files of the one that won.
        $turn = count((array) ($form->llm_trace['turns'] ?? [])) + 1;
        $folder = 't' . $turn . '-' . Str::lower(Str::random(6));
        $path = fn (string $file) => $this->storage->generatedPath($workspace->id, $form->id, "{$folder}/{$file}");

        $files = ['docx' => $path('form.docx'), 'pdf' => null, 'pages' => []];
        $this->storage->put($files['docx'], $docx);

        if ($pdf !== null) {
            $this->storage->put($files['pdf'] = $path('form.pdf'), $pdf);
        }

        foreach ((array) ($response['previews'] ?? []) as $preview) {
            $png = is_array($preview) ? $this->decode($preview['png_b64'] ?? null) : null;
            if ($png === null) {
                continue;
            }
            $page = (int) ($preview['page'] ?? count($files['pages']) + 1);
            $this->storage->put($pagePath = $path("page-{$page}.png"), $png);
            $files['pages'][] = ['page' => $page, 'path' => $pagePath];
        }

        $files['page_count'] = (int) ($response['page_count'] ?? count($files['pages']));
        $files['engine_version'] = $response['engine_version'] ?? null;
        // What the engine could not render as asked ("unknown field type…").
        $files['warnings'] = array_values(array_slice(array_filter((array) ($response['warnings'] ?? []), 'is_string'), 0, 20));
        if ($files['warnings'] !== []) {
            Log::warning('Studio form rendered with warnings', ['generated_form_id' => $form->id, 'warnings' => $files['warnings']]);
        }
        // Where it drew each section, kept with the pages it drew them on: never one rendering's boxes on another's pages.
        $files['sections'] = self::drawnSections($response['sections'] ?? null, $files['page_count']);

        return $files;
    }

    /** The most boxes of a section read: one per page, of a form of a few pages. */
    private const MAX_SECTION_BOXES = 20;

    /**
     * Where the engine drew each of the spec's sections on the PDF it
     * rendered: one entry per spec section, in spec order - its id, the
     * number its bar prints (null for a section printed unnumbered), its title
     * and one box per page, as fractions of the page from its top-left. An
     * opaque pass-through for the client to light a section with, which it
     * matches by id, else by place: so an entry is never dropped or moved. One
     * that is no section keeps its place with nothing in it; an id that is no
     * short text, or one an earlier entry has, is null. Its boxes are read
     * bounded: a box off the page or on a page the rendering does not have is
     * dropped, one past the page's edge is cut at it, a second box on a page
     * is dropped. Null when the engine says nothing of them (an engine before
     * them, no PDF).
     *
     * @return list<array{id: ?string, n: ?int, title: string, boxes: list<array{page: int, x: float, y: float, w: float, h: float}>}>|null
     */
    private static function drawnSections(mixed $sections, int $pages): ?array
    {
        if (! is_array($sections) || ! array_is_list($sections)) {
            return null;
        }
        $fraction = static fn (mixed $value) => (is_int($value) || is_float($value)) && is_finite((float) $value) ? round(min(1.0, max(0.0, (float) $value)), 4) : null;

        $drawn = [];
        $ids = [];
        foreach (array_slice($sections, 0, self::MAX_SECTIONS) as $section) {
            $section = is_array($section) ? $section : [];
            $boxes = [];
            foreach (array_slice(array_values(array_filter((array) ($section['boxes'] ?? []), 'is_array')), 0, self::MAX_SECTION_BOXES) as $box) {
                $page = $box['page'] ?? null;
                [$x, $y, $w, $h] = array_map($fraction, [$box['x'] ?? null, $box['y'] ?? null, $box['w'] ?? null, $box['h'] ?? null]);
                if (! is_int($page) || $page < 1 || ($pages > 0 && $page > $pages) || isset($boxes[$page]) || in_array(null, [$x, $y, $w, $h], true)) {
                    continue;
                }
                $w = min($w, round(1 - $x, 4));
                $h = min($h, round(1 - $y, 4));
                if ($w > 0 && $h > 0) {
                    $boxes[$page] = ['page' => $page, 'x' => $x, 'y' => $y, 'w' => $w, 'h' => $h];
                }
            }
            ksort($boxes);
            $id = $section['id'] ?? null;
            // A section's id once: a second entry with it would light the first's place.
            $id = is_string($id) && $id !== '' && mb_strlen($id) <= StudioFormSpec::MAX_ID && ! isset($ids[$id]) ? $id : null;
            if ($id !== null) {
                $ids[$id] = true;
            }
            $n = $section['n'] ?? null;
            $drawn[] = [
                'id' => $id,
                'n' => is_int($n) && $n >= 1 ? $n : null,
                'title' => is_string($section['title'] ?? null) ? Str::limit(trim($section['title']), 120, '') : '',
                'boxes' => array_values($boxes),
            ];
        }

        return $drawn;
    }

    /**
     * Bound the model's spec to what the engine renders and the template
     * allows.
     *
     * @return array<string, mixed>
     */
    public function normalize(array $spec, array $settings): array
    {
        $text = static fn (mixed $value, int $limit) => is_string($value) && trim($value) !== '' ? Str::limit(trim($value), $limit, '') : null;
        $sections = [];

        foreach (array_slice(array_values(array_filter((array) ($spec['sections'] ?? []), 'is_array')), 0, self::MAX_SECTIONS) as $index => $section) {
            $rows = [];
            foreach (array_slice(array_values(array_filter((array) ($section['rows'] ?? []), 'is_array')), 0, self::MAX_ROWS) as $row) {
                $fields = [];
                foreach (array_slice(array_values(array_filter($row, 'is_array')), 0, self::MAX_FIELDS_PER_ROW) as $field) {
                    $normalized = self::field($field);
                    if ($normalized !== null) {
                        $fields[] = (is_string($field['id'] ?? null) ? ['id' => $field['id']] : []) + $normalized;
                    }
                }
                if ($fields !== []) {
                    $rows[] = $fields;
                }
            }

            $signer = $text($section['signer'] ?? null, 60);
            $sections[] = (is_string($section['id'] ?? null) ? ['id' => $section['id']] : []) + [
                'n' => $index + 1,
                'title' => $text($section['title'] ?? null, 120) ?? '',
            ] + ($signer === null ? [] : ['signer' => $signer]) + [
                'rows' => $rows,
            ];
        }
        // Approvals print last whatever the model's order, numbered as they print.
        $sections = StudioFormSpec::signersLast($sections);
        foreach ($sections as $index => $section) {
            $sections[$index]['n'] = $index + 1;
        }
        // A role that signs a section of its own is not on the closing signatures again.
        $claimed = array_values(array_filter(array_column($sections, 'signer')));

        $prefix = (string) ($settings['form_code_prefix'] ?? '');
        $code = $text($spec['form_code'] ?? null, 32);
        if ($code !== null && $prefix !== '' && ! str_starts_with($code, $prefix)) {
            $code = $prefix . ltrim($code, '/ ');
        }

        $version = $text($spec['version_label'] ?? null, 16);
        if ($version === null || ! preg_match('/^\d{2}\.\d{4}$/', $version)) {
            $version = now()->format('m.Y');
        }

        return StudioFormSpec::withIds([
            'title' => $text($spec['title'] ?? null, 200) ?? trans('studio.generate.default_title', [], 'he'),
            // The template prints "אל:" and "מאת:" itself: the lines are the names alone.
            'to' => self::withoutLabel($text($spec['to'] ?? null, 200), 'אל|לכבוד'),
            'from' => self::withoutLabel($text($spec['from'] ?? null, 200), 'מאת'),
            'intro' => $text($spec['intro'] ?? null, 1000),
            'sections' => $sections,
            // The person's wording, else the template's own, else the
            // engine's standard declaration.
            'declaration' => self::customDeclaration($text($spec['declaration'] ?? null, 2000))
                ?? $text($settings['declaration'] ?? null, 2000)
                ?? 'default',
            // A template whose applicant does not sign at the end keeps no
            // closing row; a section's own signer still signs it.
            'signatures' => ($settings['applicant_signature'] ?? true) === false ? [] : array_values(array_slice(array_filter(array_map(
                fn ($signature) => is_array($signature) && ($role = $text($signature['role'] ?? null, 60)) !== null && ! in_array($role, $claimed, true) ? ['role' => $role] : null,
                (array) ($spec['signatures'] ?? []),
            )), 0, 4)),
            'form_code' => $code,
            'version_label' => $version,
        ]);
    }

    /**
     * One field as the engine renders it, without its id: a type of the
     * engine's own (anything unknown is text), options where it chooses or
     * ticks several.
     *
     * @return array{type: string, label: string, options: list<string>, check_digit: ?bool, width: ?string}|null
     */
    public static function field(array $field): ?array
    {
        $text = static fn (mixed $value, int $limit) => is_string($value) && trim($value) !== '' ? Str::limit(trim($value), $limit, '') : null;
        $label = $text($field['label'] ?? null, 120);
        if ($label === null) {
            return null;
        }

        $type = in_array($field['type'] ?? null, GenerateStudioFormSpecPrompt::KNOWN_TYPES, true) ? $field['type'] : 'text';

        return [
            'type' => $type,
            'label' => $label,
            'options' => in_array($type, ['choice', 'checkboxes'], true)
                ? array_values(array_slice(array_filter(array_map(fn ($option) => $text($option, 60), (array) ($field['options'] ?? []))), 0, 12))
                : [],
            'check_digit' => $type === 'id_number' ? ($field['check_digit'] ?? true) !== false : null,
            'width' => in_array($field['width'] ?? null, GenerateStudioFormSpecPrompt::WIDTHS, true) ? $field['width'] : null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function settings(StudioTemplate $template): array
    {
        $settings = array_intersect_key((array) ($template->settings ?? []), array_flip(StudioTemplate::SETTINGS_KEYS))
            + ['org_name' => null, 'form_code_prefix' => null];

        // The engine's name for the logo's alt text.
        if (isset($settings['logo_alt_he'])) {
            $settings['logo_alt'] = $settings['logo_alt_he'];
        }
        unset($settings['logo_path'], $settings['preset'], $settings['header_image_path'], $settings['footer_image_path'], $settings['header_image_name'], $settings['footer_image_name']);
        // How the template looks is the engine's, not the form's: the model
        // writes the same form whatever the style.
        foreach (StudioTemplate::STYLE_KEYS as $key) {
            unset($settings[$key]);
        }

        return $settings;
    }

    /** "אל: מינהל משאבי אנוש" as "מינהל משאבי אנוש"; "אלעד" stays. */
    private static function withoutLabel(?string $line, string $labels): ?string
    {
        if ($line === null) {
            return null;
        }
        $bare = trim((string) preg_replace('/^(?:\s*(?:' . $labels . ')(?:\s*[:׃]|\s+))+\s*/u', '', $line));

        return $bare === '' ? null : $bare;
    }

    /** The person's own words name Friday, or the weekend. */
    private const FRIDAY = '/(?<!\p{L})[ובהלמש]{0,2}שישי(?!\p{L})|יום\s*ו[\'׳](?!\p{L})|סו(?:ף|פי)\s+(?:ה)?שבוע|סופ["״]ש/u';

    /** The person's own words name Saturday, or the weekend. */
    private const SATURDAY = '/(?<!\p{L})[ובהלמש]{0,2}שבת(?:ות)?(?!\p{L})|יום\s*ש[\'׳](?!\p{L})|סו(?:ף|פי)\s+(?:ה)?שבוע|סופ["״]ש|מוצ["״]ש/u';

    /**
     * Lists of days as an Israeli public organisation works them: Sunday to
     * Thursday. Friday and Saturday come off a list of the days of the week
     * unless the person named them. Only the fields this turn made or changed:
     * what nobody asked to change stays as it was.
     *
     * @param  array<string, mixed>  $spec
     * @param  array<string, mixed>|null  $previous  the form before this turn, null for a new one
     * @return array<string, mixed>
     */
    public static function workingWeek(array $spec, ?array $previous, string $said): array
    {
        $friday = preg_match(self::FRIDAY, $said) === 1;
        $saturday = preg_match(self::SATURDAY, $said) === 1;
        if ($friday && $saturday) {
            return $spec;
        }

        $before = [];
        foreach ((array) ($previous['sections'] ?? []) as $section) {
            foreach ((array) ($section['rows'] ?? []) as $row) {
                foreach ((array) $row as $field) {
                    if (is_array($field) && isset($field['id'])) {
                        $before[$field['id']] = $field['options'] ?? [];
                    }
                }
            }
        }

        foreach ((array) ($spec['sections'] ?? []) as $s => $section) {
            foreach ((array) ($section['rows'] ?? []) as $r => $row) {
                foreach ((array) $row as $f => $field) {
                    if (! is_array($field) || ! in_array($field['type'] ?? null, ['choice', 'checkboxes'], true)) {
                        continue;
                    }
                    if (isset($field['id'], $before[$field['id']]) && $before[$field['id']] === ($field['options'] ?? [])) {
                        continue;
                    }
                    if (! self::isDayList($field)) {
                        continue;
                    }
                    $options = (array) ($field['options'] ?? []);
                    $spec['sections'][$s]['rows'][$r][$f]['options'] = array_values(array_filter($options, static function ($option) use ($friday, $saturday) {
                        $day = is_string($option) ? self::day($option) : null;

                        return ! (($day === 'שישי' && ! $friday) || ($day === 'שבת' && ! $saturday));
                    }));
                }
            }
        }

        return $spec;
    }

    /**
     * A field whose options are days of the week: three or more of them name
     * a day, and its label or an option says so ("ימים מבוקשים", "יום ראשון")
     * - not "ראשון, שני, שלישי" as the first, second and third child.
     */
    public static function isDayList(array $field): bool
    {
        $options = array_filter((array) ($field['options'] ?? []), 'is_string');
        if (count(array_filter(array_map([self::class, 'day'], $options))) < 3) {
            return false;
        }

        return collect($options)->contains(static fn (string $option) => preg_match('/^\s*יום\s/u', $option) === 1)
            || preg_match('/(?<!\p{L})(?:ה|ב|ל)?(?:יום|ימים|ימי)(?!\p{L})/u', (string) ($field['label'] ?? '')) === 1;
    }

    /**
     * The day of the week an option names: "יום ראשון", "ראשון", "יום א'"
     * are all ראשון. A letter alone is a day only after "יום".
     */
    public static function day(string $option): ?string
    {
        $text = trim((string) preg_replace('/["\'׳״]/u', '', $option));
        $named = preg_match('/^יום\s+(.+)$/u', $text, $match) === 1;
        $word = $named ? trim($match[1]) : $text;
        $days = ['ראשון' => 'ראשון', 'שני' => 'שני', 'שלישי' => 'שלישי', 'רביעי' => 'רביעי', 'חמישי' => 'חמישי', 'שישי' => 'שישי', 'שבת' => 'שבת'];
        $letters = ['א' => 'ראשון', 'ב' => 'שני', 'ג' => 'שלישי', 'ד' => 'רביעי', 'ה' => 'חמישי', 'ו' => 'שישי', 'ש' => 'שבת'];

        return $days[$word] ?? ($named ? ($letters[$word] ?? null) : null);
    }

    private static function customDeclaration(?string $declaration): ?string
    {
        return $declaration === null || strtolower($declaration) === 'default' ? null : $declaration;
    }

    private function decode(mixed $b64): ?string
    {
        if (! is_string($b64) || $b64 === '') {
            return null;
        }

        $bytes = base64_decode($b64, true);

        return is_string($bytes) && $bytes !== '' ? $bytes : null;
    }
}
