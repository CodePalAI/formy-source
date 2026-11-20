<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Managed submission-copy integrations used to default their `sender_name`
     * to the workspace name. Auto-provisioned workspaces are named
     * "סביבת העבודה שלי", so respondents received the copy of their answers
     * from a sender literally called "My workspace". Reset only the rows that
     * still carry that untouched default; anything an owner edited is left
     * alone.
     */
    private const PURPOSE = 'email_field_submission_copy';

    private const DEFAULT_WORKSPACE_NAMES = ['סביבת העבודה שלי', 'My Workspace'];

    public function up(): void
    {
        if (! Schema::hasTable('form_integrations')) {
            return;
        }

        $senderName = (string) config('app.name');
        if ($senderName === '') {
            return;
        }

        DB::table('form_integrations')
            ->where('integration_id', 'email')
            ->orderBy('id')
            ->chunkById(200, function ($integrations) use ($senderName): void {
                foreach ($integrations as $integration) {
                    $data = json_decode((string) $integration->data, true);
                    if (! is_array($data)) {
                        continue;
                    }

                    if (($data['purpose'] ?? null) !== self::PURPOSE) {
                        continue;
                    }

                    if (! in_array($data['sender_name'] ?? null, self::DEFAULT_WORKSPACE_NAMES, true)) {
                        continue;
                    }

                    $data['sender_name'] = $senderName;

                    DB::table('form_integrations')
                        ->where('id', $integration->id)
                        ->update(['data' => json_encode($data, JSON_UNESCAPED_UNICODE)]);
                }
            });
    }

    public function down(): void
    {
        // Irreversible: the previous per-workspace value is not recoverable.
    }
};
