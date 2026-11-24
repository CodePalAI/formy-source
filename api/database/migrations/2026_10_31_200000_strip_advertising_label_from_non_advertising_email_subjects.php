<?php

use App\Models\Email\EmailMessage;
use App\Service\Email\EmailTemplateRenderer;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Only advertising (marketing) mail carries the "פרסומת" subject label. Strips
 * a "פרסומת:" typed into the stored subject of any other category, including
 * the template copy an approved broadcast froze in its dispatch snapshot.
 * Marketing subjects are left exactly as authored.
 */
return new class () extends Migration {
    public function up(): void
    {
        $this->rewrite('email_templates', 'content', fn (array $content, ?string $category) => $this->strip($content, $category));
        $this->rewrite('email_template_versions', 'content', fn (array $content, ?string $category) => $this->strip($content, $category));
        $this->rewrite('email_broadcasts', 'dispatch_snapshot', function (array $snapshot) {
            if (is_array($snapshot['template']['content'] ?? null)) {
                $snapshot['template']['content'] = $this->strip(
                    $snapshot['template']['content'],
                    $snapshot['template']['category'] ?? EmailMessage::CATEGORY_MARKETING,
                );
            }

            return $snapshot;
        });
    }

    public function down(): void
    {
        // The stripped prefix is not restored: non-advertising mail should not carry it.
    }

    private function rewrite(string $tableName, string $column, callable $transform): void
    {
        $columns = ['id', $column];
        if ($column === 'content') {
            $columns[] = 'category';
        }

        DB::table($tableName)->whereNotNull($column)->select($columns)->orderBy('id')
            ->chunkById(200, function ($rows) use ($tableName, $column, $transform) {
                foreach ($rows as $row) {
                    $decoded = json_decode((string) $row->{$column}, true);
                    if (! is_array($decoded)) {
                        continue;
                    }

                    $updated = $transform($decoded, $row->category ?? null);
                    if ($updated !== $decoded) {
                        DB::table($tableName)->where('id', $row->id)->update([
                            $column => json_encode($updated, JSON_UNESCAPED_UNICODE),
                        ]);
                    }
                }
            });
    }

    private function strip(array $content, ?string $category): array
    {
        if (in_array($category, EmailMessage::ADVERTISING_CATEGORIES, true)) {
            return $content;
        }

        $label = (string) config('email.advertising_label.text', '');
        foreach ($content as $locale => $localized) {
            $subject = is_array($localized) ? ($localized['subject'] ?? null) : null;
            if (is_string($subject)) {
                $content[$locale]['subject'] = EmailTemplateRenderer::stripLabel($subject, $label);
            }
        }

        return $content;
    }
};
