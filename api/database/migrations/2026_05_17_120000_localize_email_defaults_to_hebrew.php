<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    private const OLD_SUBMITTED_TEXT = 'Amazing, we saved your answers. Thank you for your time and have a great day!';

    private const NEW_SUBMITTED_TEXT = 'מעולה, התגובה שלכם נשמרה. תודה שהקדשתם מזמנכם.';

    private const SUBJECTS_TO_HEBREW = [
        'New form submission' => 'התקבלה תגובה חדשה לטופס',
        'New submission' => 'התקבלה תגובה חדשה לטופס',
        'We saved your answers' => 'התגובה שלכם נשמרה',
        'Your answers were saved successfully' => 'התגובה שלכם נשמרה',
    ];

    private const CONTENT_TO_HEBREW = [
        'Hello 👋 <br>This is a confirmation that your submission was saved successfully.' => 'שלום 👋 <br>זהו אישור שהתגובה שלכם נשמרה בהצלחה.',
        'Hello there 👋 <br>This is a confirmation that your submission was successfully saved.' => 'שלום 👋 <br>זהו אישור שהתגובה שלכם נשמרה בהצלחה.',
        '<p>Hello there 👋 <br>This is a confirmation that your submission was successfully saved.</p>' => '<p>שלום 👋 <br>זהו אישור שהתגובה שלכם נשמרה בהצלחה.</p>',
        'Hello there 👋 <br>New form submission received.' => 'שלום 👋 <br>התקבלה תגובה חדשה בטופס.',
        '<p>Hello there 👋 <br>New form submission received.</p>' => '<p>שלום 👋 <br>התקבלה תגובה חדשה בטופס.</p>',
    ];

    public function up(): void
    {
        if (Schema::hasTable('forms') && Schema::hasColumn('forms', 'submitted_text')) {
            DB::table('forms')
                ->where('submitted_text', self::OLD_SUBMITTED_TEXT)
                ->update(['submitted_text' => self::NEW_SUBMITTED_TEXT]);
        }

        $this->updateEmailIntegrationDefaults(self::SUBJECTS_TO_HEBREW, self::CONTENT_TO_HEBREW);
    }

    public function down(): void
    {
        if (Schema::hasTable('forms') && Schema::hasColumn('forms', 'submitted_text')) {
            DB::table('forms')
                ->where('submitted_text', self::NEW_SUBMITTED_TEXT)
                ->update(['submitted_text' => self::OLD_SUBMITTED_TEXT]);
        }

        $this->updateEmailIntegrationDefaults(
            array_flip(self::SUBJECTS_TO_HEBREW),
            array_flip(self::CONTENT_TO_HEBREW)
        );
    }

    /**
     * Update only exact historical defaults, leaving custom user-authored copy unchanged.
     */
    private function updateEmailIntegrationDefaults(array $subjectMap, array $contentMap): void
    {
        if (! Schema::hasTable('form_integrations') || ! Schema::hasColumn('form_integrations', 'data')) {
            return;
        }

        DB::table('form_integrations')
            ->where('integration_id', 'email')
            ->select(['id', 'data'])
            ->chunkById(100, function ($rows) use ($subjectMap, $contentMap) {
                foreach ($rows as $row) {
                    $data = $this->decodeIntegrationData($row->data);
                    $changed = false;

                    if (isset($data['subject'], $subjectMap[$data['subject']])) {
                        $data['subject'] = $subjectMap[$data['subject']];
                        $changed = true;
                    }

                    if (isset($data['email_content'], $contentMap[$data['email_content']])) {
                        $data['email_content'] = $contentMap[$data['email_content']];
                        $changed = true;
                    }

                    if (! $changed) {
                        continue;
                    }

                    DB::table('form_integrations')
                        ->where('id', $row->id)
                        ->update(['data' => json_encode($data, JSON_UNESCAPED_UNICODE)]);
                }
            });
    }

    private function decodeIntegrationData(mixed $data): array
    {
        if (is_array($data)) {
            return $data;
        }

        if (is_object($data)) {
            return (array) $data;
        }

        if (! is_string($data) || $data === '') {
            return [];
        }

        $decoded = json_decode($data, true);

        return is_array($decoded) ? $decoded : [];
    }
};
