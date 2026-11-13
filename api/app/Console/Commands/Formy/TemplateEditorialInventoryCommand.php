<?php

namespace App\Console\Commands\Formy;

use App\Models\Template;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Console\Command;

class TemplateEditorialInventoryCommand extends Command
{
    protected $signature = 'formy:template-editorial-inventory {--public-only : Only currently listed records}';

    protected $description = 'Read-only JSONL template provenance and approval inventory (no content or writes).';

    public function handle(TemplateContentFiles $files): int
    {
        $owned = $files->ownedSlugs();
        // An owned template is its file, not its row (client/data/templates/README.md):
        // one line from the file, with its system row's id when it has one.
        $ownedRows = Template::query()->whereNull('creator_id')->whereIn('slug', $owned)->get()->keyBy('slug');

        Template::query()
            ->when($this->option('public-only'), fn ($query) => $query->where('publicly_listed', true))
            ->chunkById(100, function ($templates) use ($ownedRows) {
                foreach ($templates as $template) {
                    if ($ownedRows->get($template->slug)?->is($template)) {
                        continue;
                    }
                    $this->record([
                        'id' => $template->id,
                        'slug' => $template->slug,
                        'publicly_listed' => $template->publicly_listed,
                        'content_origin' => $template->content_origin ?? 'unknown',
                        'replaced' => null,
                        'revamped_at' => null,
                        'updated_at' => $template->updated_at?->toISOString(),
                    ]);
                }
            });

        foreach ($owned as $slug) {
            $record = $files->ownedRecord($slug);
            if ($this->option('public-only') && $record['publicly_listed'] !== true) {
                continue;
            }
            $this->record([
                'id' => $ownedRows->get($slug)?->id,
                'slug' => $slug,
                'publicly_listed' => $record['publicly_listed'],
                'content_origin' => TemplateContentFiles::FORMY_ORIGIN,
                'replaced' => $record['provenance']['replaced'],
                'revamped_at' => $record['provenance']['revamped_at'],
                // The row's timestamp is not the content's; revamped_at is.
                'updated_at' => null,
            ]);
        }

        return self::SUCCESS;
    }

    /**
     * One JSONL line, with the approval every template carries. Tomer Gal's
     * standing approval (config/formy.php `editorial`) covers the whole catalog:
     * it is an approval for publication, not a manual fact-check, so the
     * fact-check stays unrecorded. There is no template fact-check ledger; do
     * not infer one from visibility, provenance, approval or a technical check.
     */
    private function record(array $line): void
    {
        $approval = config('formy.editorial.standing_approval');
        $updatedAt = $line['updated_at'];
        unset($line['updated_at']);

        $this->line(json_encode([
            ...$line,
            'review_status' => $approval ? 'approved_standing' : 'not_recorded',
            ...($approval ? [
                'approved_by' => $approval['approved_by'],
                'approval' => $approval['approval'],
            ] : []),
            'factcheck_recorded' => false,
            'updated_at' => $updatedAt,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    }
}
