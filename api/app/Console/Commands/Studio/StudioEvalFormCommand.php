<?php

namespace App\Console\Commands\Studio;

use App\Console\Commands\Concerns\WakesStudioEngine;
use App\Models\Studio\StudioGeneratedForm;
use App\Models\Studio\StudioTemplate;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\StudioFormGenerator;
use App\Service\Studio\StudioStorage;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * A new form, then four follow-ups, against the real model and engine: does
 * each follow-up change only what it asks, and how long does each turn take?
 *
 *   php artisan studio:eval-form 404
 *
 * Nothing it makes is kept: the form's rows are rolled back and its files
 * deleted.
 */
class StudioEvalFormCommand extends Command
{
    use WakesStudioEngine;

    protected $signature = 'studio:eval-form
                            {workspace : Workspace id}
                            {--template= : Template id (default: the workspace\'s default)}
                            {--user= : Email of the member the turns are asked as (default: the first owner)}
                            {--json : Print the report as JSON}';

    protected $description = 'Make a form and change it four times through the Document Studio generator, judging that each follow-up changes only what it asks.';

    private const REQUEST = 'טופס בקשה לעבודה היברידית לעובדי הביטוח הלאומי: פרטי העובד, ימים מבוקשים, אישור ממונה ישיר ואישור מנהל אגף';

    public function handle(StudioFormGenerator $generator, StudioStorage $storage): int
    {
        if (! $this->wakeStudioEngine()) {
            return self::FAILURE;
        }

        $workspace = Workspace::find((int) $this->argument('workspace'));
        $template = $workspace === null ? null : StudioTemplate::forWorkspace($workspace)
            ->when($this->option('template'), fn ($query) => $query->whereKey($this->option('template')), fn ($query) => $query->orderByDesc('is_default'))
            ->first();
        $user = $workspace === null ? null : ($this->option('user')
            ? User::query()->where('email', strtolower(trim((string) $this->option('user'))))->first()
            : $workspace->owners()->first());
        if ($workspace === null || $template === null || $user === null) {
            $this->error('Give a workspace with a template and a member.');

            return self::FAILURE;
        }

        $rows = [];
        $formId = null;
        DB::beginTransaction();

        try {
            $messages = [['role' => 'user', 'content' => self::REQUEST]];
            $started = microtime(true);
            $result = $generator->generate($workspace, $user, $template, null, $messages);
            $form = $result['form'];
            $formId = $form->id;
            $rows[] = $this->row('make', self::REQUEST, $started, $result, [], fn () => count($form->spec['sections'] ?? []) > 0 ? [] : ['no sections']);

            foreach ($this->followUps((array) $form->spec) as [$name, $message, $judge]) {
                $before = (array) $form->fresh()->spec;
                $messages = [...(array) $form->fresh()->chat, ['role' => 'user', 'content' => $message]];
                $started = microtime(true);
                $result = $generator->generate($workspace, $user, $template, $form->fresh(), $messages);
                $after = (array) $result['form']->spec;
                $rows[] = $this->row($name, $message, $started, $result, $result['form']->files['warnings'] ?? [], fn () => $judge($before, $after));
            }
        } catch (Throwable $exception) {
            $rows[] = ['turn' => 'error', 'pass' => false, 'seconds' => null, 'failures' => [$exception->getMessage()], 'reply_he' => '', 'warnings' => []];
        } finally {
            DB::rollBack();
            if ($formId !== null) {
                rescue(fn () => $storage->disk()->deleteDirectory(dirname($storage->generatedPath($workspace->id, $formId, 'x'))), report: false);
            }
        }

        if ($this->option('json')) {
            $this->line(json_encode(['workspace' => $workspace->id, 'turns' => $rows], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        } else {
            foreach ($rows as $row) {
                $this->line(sprintf('%-14s %s %6ss  %s', $row['turn'], $row['pass'] ? '<info>✓</info>' : '<error>✗</error>', $row['seconds'] ?? '—', implode('; ', $row['failures']) ?: $row['reply_he']));
                foreach ($row['warnings'] as $warning) {
                    $this->line("               engine: {$warning}");
                }
            }
        }

        return collect($rows)->every(fn (array $row) => $row['pass']) ? self::SUCCESS : self::FAILURE;
    }

    /**
     * The follow-ups, built from the form the first turn made, each with
     * what it may change.
     *
     * @return list<array{0: string, 1: string, 2: callable(array, array): list<string>}>
     */
    private function followUps(array $spec): array
    {
        $first = $spec['sections'][0] ?? [];
        $firstLabel = (string) (($first['rows'][0][0] ?? [])['label'] ?? 'שם מלא');
        $firstTitle = (string) ($first['title'] ?? 'פרטי העובד');
        // A field the section does not have yet: one it has is rightly asked about, not added.
        $labels = implode(' ', array_map(static fn ($field) => is_array($field) ? (string) ($field['label'] ?? '') : '', array_merge(...array_map(static fn ($row) => (array) $row, (array) ($first['rows'] ?? [[]])))));
        $newField = collect(['טלפון נייד' => 'מספר טלפון נייד', 'דואר אלקטרוני' => 'כתובת דואר אלקטרוני', 'תאריך לידה' => 'תאריך לידה', 'זהות' => 'מספר זהות'])
            ->first(static fn (string $field, string $word) => ! str_contains($labels, $word)) ?? 'הערות';
        $last = end($spec['sections']) ?: [];

        return [
            ['add section', 'הוסיפו סעיף פרטי בנק', fn (array $before, array $after) => [
                ...$this->untouched($before, $after, []),
                ...(count($after['sections']) === count($before['sections']) + 1 ? [] : ['no section was added']),
            ]],
            ['add field', "הוסיפו לסעיף „{$firstTitle}“ שדה {$newField}", fn (array $before, array $after) => [
                ...$this->untouched($before, $after, [$first['id'] ?? '']),
                ...($this->fields($after, $first['id'] ?? '') === $this->fields($before, $first['id'] ?? '') + 1 ? [] : ['no field was added to ' . ($first['title'] ?? '')]),
            ]],
            ['rename field', "שנו את השדה \"{$firstLabel}\" ל\"{$firstLabel} כפי שמופיע בתעודת הזהות\"", fn (array $before, array $after) => [
                ...$this->untouched($before, $after, [$first['id'] ?? '']),
                ...(str_contains(json_encode($after['sections'][0] ?? [], JSON_UNESCAPED_UNICODE), 'כפי שמופיע בתעודת הזהות') ? [] : ["\"{$firstLabel}\" was not renamed"]),
            ]],
            ['remove section', 'הסירו את הסעיף "' . ($last['title'] ?? '') . '"', fn (array $before, array $after) => [
                ...$this->untouched($before, $after, [$last['id'] ?? '']),
                ...(collect($after['sections'])->contains('id', $last['id'] ?? null) ? ['"' . ($last['title'] ?? '') . '" is still there'] : []),
            ]],
        ];
    }

    /**
     * The sections that changed though nobody asked. Compared by content, not
     * key order: Postgres keeps a stored spec's keys in its own order.
     *
     * @return list<string>
     */
    private function untouched(array $before, array $after, array $mayChange): array
    {
        $before = self::canonical($before);
        $after = self::canonical($after);
        $byId = static fn (array $spec) => collect($spec['sections'] ?? [])->mapWithKeys(fn (array $section) => [$section['id'] => array_diff_key($section, ['n' => true])]);
        $kept = $byId($after);
        $failures = [];
        foreach ($byId($before) as $id => $section) {
            if (! in_array($id, $mayChange, true) && $kept->has($id) && $kept->get($id) !== $section) {
                $failures[] = "\"{$section['title']}\" changed though nobody asked";
            }
            if (! in_array($id, $mayChange, true) && ! $kept->has($id)) {
                $failures[] = "\"{$section['title']}\" disappeared";
            }
        }
        foreach (['title', 'to', 'from', 'intro', 'declaration', 'signatures', 'form_code', 'version_label'] as $key) {
            if (($before[$key] ?? null) !== ($after[$key] ?? null)) {
                $failures[] = "{$key} changed though nobody asked";
            }
        }

        return $failures;
    }

    /** Every object's keys in one order, lists as they are. */
    private static function canonical(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }
        if (! array_is_list($value)) {
            ksort($value);
        }

        return array_map([self::class, 'canonical'], $value);
    }

    private function fields(array $spec, string $section): int
    {
        return (int) collect($spec['sections'] ?? [])->where('id', $section)->sum(fn (array $s) => array_sum(array_map('count', $s['rows'] ?? [])));
    }

    /** @return array<string, mixed> */
    private function row(string $turn, string $message, float $started, array $result, array $warnings, callable $judge): array
    {
        $seconds = round(microtime(true) - $started, 1);
        $failures = $result['error'] !== null ? [$result['error']] : [];
        if ($result['form'] instanceof StudioGeneratedForm && $result['form']->status !== StudioGeneratedForm::STATUS_READY) {
            $failures[] = 'the form is ' . $result['form']->status;
        }
        $failures = [...$failures, ...$judge(), ...self::printed((array) ($result['form']?->spec ?? []))];

        return ['turn' => $turn, 'message' => $message, 'pass' => $failures === [], 'seconds' => $seconds, 'failures' => $failures, 'reply_he' => (string) $result['reply_he'], 'warnings' => array_values($warnings)];
    }

    /**
     * What the template would print wrong, whatever the turn: "אל: אל: …"
     * (the addressee with the label the template adds), or a day the
     * organisation does not work in a list of days nobody asked for.
     *
     * @return list<string>
     */
    public static function printed(array $spec): array
    {
        $failures = [];
        foreach (['to' => 'אל|לכבוד', 'from' => 'מאת'] as $key => $labels) {
            if (preg_match('/^\s*(?:' . $labels . ')(?:\s*[:׃]|\s+)/u', (string) ($spec[$key] ?? '')) === 1) {
                $failures[] = "{$key} repeats the label the template prints: \"{$spec[$key]}\"";
            }
        }
        foreach ((array) ($spec['sections'] ?? []) as $section) {
            foreach ((array) ($section['rows'] ?? []) as $row) {
                foreach ((array) $row as $field) {
                    if (! is_array($field) || ! StudioFormGenerator::isDayList($field)) {
                        continue;
                    }
                    foreach ((array) ($field['options'] ?? []) as $option) {
                        $day = is_string($option) ? StudioFormGenerator::day($option) : null;
                        if (in_array($day, ['שישי', 'שבת'], true)) {
                            $failures[] = '"' . ($field['label'] ?? '') . "\" offers \"{$option}\", a day the organisation does not work";
                        }
                    }
                }
            }
        }

        return array_values(array_unique($failures));
    }
}
