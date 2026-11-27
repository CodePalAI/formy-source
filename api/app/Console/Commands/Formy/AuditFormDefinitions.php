<?php

namespace App\Console\Commands\Formy;

use App\Models\Forms\Form;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Forms\FormRegex;
use Illuminate\Console\Command;

/**
 * Reports stored form definitions that the current validation rules would
 * reject.
 *
 * The rules those definitions break run at save time, so a form written before
 * a rule existed keeps whatever it has until someone opens it and presses save
 * -- which may be never. Each of these failures is silent by nature: a regex
 * that never matches, a condition group too deep to evaluate, two fields whose
 * answers overwrite each other. Nobody reports them because nobody can see
 * them; the form owner just gets fewer answers than they should.
 *
 * Read-only on purpose. Rewriting someone's form definition unattended is not
 * a repair, it is a second silent change on top of the first. This finds the
 * forms and names the field; a person decides what the rule was meant to say.
 */
class AuditFormDefinitions extends Command
{
    protected $signature = 'formy:audit-form-definitions
                            {--form= : Audit a single form id}
                            {--workspace= : Limit to one workspace id}
                            {--limit=0 : Stop after this many affected forms (0 = no limit)}';

    protected $description = 'Report stored form definitions that current validation would reject';

    public function handle(): int
    {
        $limit = max(0, (int) $this->option('limit'));
        $findings = [];
        $scanned = 0;

        $query = Form::query()->select(['id', 'title', 'workspace_id', 'properties']);

        if ($formId = $this->option('form')) {
            $query->where('id', $formId);
        }

        if ($workspaceId = $this->option('workspace')) {
            $query->where('workspace_id', $workspaceId);
        }

        // Definitions are large; chunking keeps a full-table audit inside a
        // sane memory budget on an instance with many forms.
        $query->chunkById(100, function ($forms) use (&$findings, &$scanned, $limit) {
            foreach ($forms as $form) {
                $scanned++;
                $issues = $this->inspect($form);

                if ($issues !== []) {
                    $findings[] = ['form' => $form, 'issues' => $issues];
                }

                if ($limit > 0 && count($findings) >= $limit) {
                    return false;
                }
            }

            return true;
        });

        $this->line("Scanned {$scanned} form(s).");

        if ($findings === []) {
            $this->info('No form definitions need attention.');

            return self::SUCCESS;
        }

        foreach ($findings as $finding) {
            $form = $finding['form'];
            $this->newLine();
            $this->warn("Form {$form->id} — {$form->title} (workspace {$form->workspace_id})");
            foreach ($finding['issues'] as $issue) {
                $this->line("  • {$issue}");
            }
        }

        $this->newLine();
        $this->warn(count($findings) . ' form(s) need attention.');

        // Non-zero so CI or a cron wrapper can act on it, while the report
        // itself is still the useful output.
        return self::FAILURE;
    }

    /**
     * @return string[]
     */
    private function inspect(Form $form): array
    {
        $issues = [];
        $properties = is_array($form->properties) ? $form->properties : [];

        $seenIds = [];
        foreach ($properties as $property) {
            if (!is_array($property)) {
                continue;
            }

            $name = $property['name'] ?? '(unnamed)';
            $id = $property['id'] ?? null;

            if (is_string($id) && $id !== '') {
                if (isset($seenIds[$id])) {
                    $issues[] = "duplicate field id \"{$id}\" on \"{$name}\" — its answers overwrite \"{$seenIds[$id]}\"";
                } else {
                    $seenIds[$id] = $name;
                }
            }

            $conditions = $property['logic']['conditions'] ?? null;
            if (!is_array($conditions)) {
                continue;
            }

            $depth = $this->depthOf($conditions);
            if ($depth > FormLogicConditionChecker::MAX_CONDITION_DEPTH) {
                $issues[] = "\"{$name}\" nests conditions {$depth} deep (limit "
                    . FormLogicConditionChecker::MAX_CONDITION_DEPTH . ') — the logic never fires';
            }

            $count = $this->countOf($conditions);
            if ($count > FormLogicConditionChecker::MAX_CONDITION_COUNT) {
                $issues[] = "\"{$name}\" has {$count} conditions (limit "
                    . FormLogicConditionChecker::MAX_CONDITION_COUNT . ')';
            }

            foreach ($this->patternsIn($conditions) as $pattern) {
                if (!FormRegex::isValid($pattern)) {
                    $issues[] = "\"{$name}\" uses a pattern that cannot run: {$pattern}";
                }
            }
        }

        return $issues;
    }

    private function depthOf(mixed $node, int $depth = 0): int
    {
        // Bounded so auditing a pathological definition cannot itself be the
        // thing that falls over.
        if (!is_array($node) || $depth > FormLogicConditionChecker::MAX_CONDITION_DEPTH + 5) {
            return $depth;
        }

        $children = $node['children'] ?? null;
        if (!is_array($children) || $children === []) {
            return $depth;
        }

        $deepest = $depth;
        foreach ($children as $child) {
            $deepest = max($deepest, $this->depthOf($child, $depth + 1));
        }

        return $deepest;
    }

    private function countOf(mixed $node, int $depth = 0): int
    {
        if (!is_array($node) || $depth > FormLogicConditionChecker::MAX_CONDITION_DEPTH + 5) {
            return 0;
        }

        $children = $node['children'] ?? null;
        if (!is_array($children)) {
            return 1;
        }

        $total = 0;
        foreach ($children as $child) {
            $total += $this->countOf($child, $depth + 1);
        }

        return $total;
    }

    /**
     * @return string[]
     */
    private function patternsIn(mixed $node, int $depth = 0): array
    {
        if (!is_array($node) || $depth > FormLogicConditionChecker::MAX_CONDITION_DEPTH + 5) {
            return [];
        }

        $children = $node['children'] ?? null;
        if (is_array($children)) {
            $found = [];
            foreach ($children as $child) {
                $found = array_merge($found, $this->patternsIn($child, $depth + 1));
            }

            return $found;
        }

        $operator = $node['value']['operator'] ?? null;
        if ($operator !== 'matches_regex' && $operator !== 'does_not_match_regex') {
            return [];
        }

        $value = $node['value']['value'] ?? null;

        return is_string($value) ? [$value] : [];
    }
}
