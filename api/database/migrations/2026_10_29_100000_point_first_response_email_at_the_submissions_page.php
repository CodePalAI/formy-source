<?php

use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTemplateValidator;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Bring the stored "first response received" email up to its shipped file.
 *
 * Its only button, "view responses", linked to the public fill page, so the
 * owner who clicked it landed on a blank copy of the form and took it for an
 * empty response. The shipped file now links to the form's responses page.
 *
 * System templates live in the database, and `email:bootstrap` imports only
 * the missing ones, so an edited file never reaches an installation that is
 * already running. This copies the file in, but only over the exact content
 * that was shipped before: a copy an admin has edited since is left alone and
 * logged, for them to update by hand. A missing template is left for
 * `email:bootstrap`, which imports the new file.
 */
return new class () extends Migration {
    private const KEY = 'lifecycle.form-first-submission';

    private const PREVIOUS_CONTENT = <<<'JSON'
        {"he": {"subject": "התקבלה התשובה הראשונה ב{{ form.title }}", "preheader": "אפשר לראות אותה בלוח התשובות", "blocks": [{"type": "heading", "text": "יש תשובה ראשונה"}, {"type": "paragraph", "text": "{{ form.title }} קיבל את התשובה הראשונה שלו. מכאן זה בדרך כלל מתגלגל."}, {"type": "button", "text": "צפייה בתשובות", "url": "{{ form.url }}"}, {"type": "divider"}, {"type": "paragraph", "text": "כדי להפסיק לקבל עדכונים מסוג זה אפשר <a href=\"{{ unsubscribe_url }}\">להסיר את הכתובת מהרשימה</a> או <a href=\"{{ preferences_url }}\">לעדכן את העדפות הדיוור</a>."}]}}
        JSON;

    // The footer the template first shipped with, before its Hebrew was made
    // gender-neutral. A copy imported that early is just as unedited.
    private const FIRST_FOOTER = 'אם אינך מעוניין לקבל עדכונים מסוג זה אפשר <a href="{{ unsubscribe_url }}">להסיר את עצמך מהרשימה</a> או <a href="{{ preferences_url }}">לעדכן את העדפות הדיוור</a>.';

    public function up(): void
    {
        $shipped = json_decode(
            file_get_contents(database_path('email-templates/'.self::KEY.'.json')),
            true,
            512,
            JSON_THROW_ON_ERROR,
        );

        $first = $this->previous();
        $first['he']['blocks'][4]['text'] = self::FIRST_FOOTER;

        $this->replace([$this->previous(), $first], $shipped['content'], 'up');
    }

    public function down(): void
    {
        $shipped = json_decode(
            file_get_contents(database_path('email-templates/'.self::KEY.'.json')),
            true,
            512,
            JSON_THROW_ON_ERROR,
        );

        $this->replace([$shipped['content']], $this->previous(), 'down');
    }

    private function previous(): array
    {
        return json_decode(trim(self::PREVIOUS_CONTENT), true, 512, JSON_THROW_ON_ERROR);
    }

    /** @param list<array> $from */
    private function replace(array $from, array $to, string $direction): void
    {
        DB::transaction(function () use ($from, $to, $direction) {
            $template = EmailTemplate::query()
                ->where('key', self::KEY)
                ->where('is_system', true)
                ->lockForUpdate()
                ->first();

            if ($template === null) {
                Log::info('First-response email migration: no stored template, nothing to update', [
                    'key' => self::KEY,
                    'direction' => $direction,
                ]);

                return;
            }

            $current = $this->canonical($template->content ?? []);

            if ($current === $this->canonical($to)) {
                return;
            }

            if (! in_array($current, array_map(fn (array $content) => $this->canonical($content), $from), true)) {
                Log::warning('First-response email migration: stored template was edited, left unchanged', [
                    'key' => self::KEY,
                    'template_id' => $template->id,
                    'direction' => $direction,
                ]);

                return;
            }

            $candidate = clone $template;
            $candidate->content = $to;
            $errors = app(EmailTemplateValidator::class)->validate($candidate);

            if ($errors !== []) {
                Log::error('First-response email migration: new content failed validation, left unchanged', [
                    'key' => self::KEY,
                    'template_id' => $template->id,
                    'direction' => $direction,
                    'errors' => $errors,
                ]);

                return;
            }

            $template->snapshot(note: 'עדכון לגרסה ששוחררה');
            $template->forceFill([
                'content' => $to,
                'validation_errors' => null,
                'last_validated_at' => now(),
                'version' => ($template->version ?? 0) + 1,
            ])->save();

            Log::info('First-response email migration: stored template updated', [
                'key' => self::KEY,
                'template_id' => $template->id,
                'direction' => $direction,
            ]);
        });
    }

    private function canonical(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }

        if (! array_is_list($value)) {
            ksort($value);
        }

        return array_map(fn ($item) => $this->canonical($item), $value);
    }
};
