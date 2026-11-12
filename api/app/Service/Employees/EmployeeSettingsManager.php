<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeSettings;
use App\Models\User;
use App\Models\Workspace;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Throwable;

/**
 * The product's settings (contract §2.10): the organisation's name and logo,
 * the summary's extra fields, the message templates, and the link and
 * attention timings. The first read seeds the document catalog.
 */
class EmployeeSettingsManager
{
    public function __construct(
        private CatalogSeeder $catalog,
        private CasePresenter $presenter,
        private EmployeeStorage $storage,
        private EmployeeAudit $audit,
    ) {
    }

    public function show(Workspace $workspace): array
    {
        return $this->json($workspace, $this->catalog->ensure($workspace));
    }

    /** Applies the given keys (null puts a default back) and logs their names. */
    public function update(Workspace $workspace, User $user, array $input): array
    {
        $settings = $this->catalog->ensure($workspace);
        $changed = [];

        if (array_key_exists('org_name', $input)) {
            $name = trim((string) ($input['org_name'] ?? ''));
            $settings->org_name = $name === '' ? null : $name;
            $changed[] = 'org_name';
        }
        if (array_key_exists('summary_fields', $input)) {
            $fields = [];
            foreach ((array) ($input['summary_fields'] ?? []) as $field) {
                $fields[] = ['key' => trim((string) $field['key']), 'label' => trim((string) $field['label'])];
            }
            $settings->summary_fields = $fields === [] ? null : $fields;
            $changed[] = 'summary_fields';
        }
        if (array_key_exists('message_templates', $input)) {
            $saved = is_array($settings->message_templates) ? $settings->message_templates : [];
            $given = (array) ($input['message_templates'] ?? []);
            foreach (EmployeeMessenger::TEMPLATE_KEYS as $key) {
                if ($input['message_templates'] === null || (array_key_exists($key, $given) && ! filled($given[$key]))) {
                    unset($saved[$key]);
                } elseif (array_key_exists($key, $given)) {
                    $saved[$key] = EmployeeMessenger::sanitizeTemplate((string) $given[$key]);
                }
            }
            $settings->message_templates = $saved === [] ? null : $saved;
            $changed[] = 'message_templates';
        }
        foreach (['link_ttl_days', 'stall_days'] as $key) {
            if (array_key_exists($key, $input)) {
                $settings->{$key} = (int) $input[$key];
                $changed[] = $key;
            }
        }
        if (array_key_exists('setup_completed', $input)) {
            $settings->setup_completed_at = $input['setup_completed'] ? ($settings->setup_completed_at ?? now()) : null;
            $changed[] = 'setup_completed';
        }

        if ($changed !== []) {
            $settings->save();
            $this->audit->record((int) $workspace->id, null, 'settings.updated', ['keys' => $changed], $user, subjectType: 'settings', subjectId: $settings->id);
        }

        return $this->json($workspace, $settings);
    }

    /** Replaces the logo; it is kept privately and shown through a signed URL. */
    public function storeLogo(Workspace $workspace, User $user, UploadedFile $logo): array
    {
        $settings = $this->catalog->ensure($workspace);
        $ext = match (strtolower((string) $logo->guessExtension())) {
            'png' => 'png',
            'webp' => 'webp',
            default => 'jpg',
        };
        $path = $this->storage->workspacePrefix((int) $workspace->id) . '/settings/logo-' . Str::lower(Str::random(16)) . '.' . $ext;
        $this->storage->put($path, (string) file_get_contents($logo->getRealPath()));

        $old = $settings->logo_path;
        $settings->forceFill(['logo_path' => $path])->save();
        if (is_string($old) && $old !== '' && $old !== $path && EmployeeStorage::isKey($old)) {
            try {
                $this->storage->delete($old);
            } catch (Throwable) {
                // A stale logo left behind is harmless; the new one is saved.
            }
        }

        $this->audit->record((int) $workspace->id, null, 'settings.updated', ['keys' => ['logo']], $user, subjectType: 'settings', subjectId: $settings->id);

        return $this->json($workspace, $settings);
    }

    public function json(Workspace $workspace, EmployeeSettings $settings): array
    {
        return [
            'org_name' => $settings->org_name,
            'logo_url' => $this->presenter->logoUrl($settings),
            'summary_fields' => array_values((array) ($settings->summary_fields ?? [])),
            'message_templates' => EmployeeMessenger::templates($settings),
            'link_ttl_days' => (int) ($settings->link_ttl_days ?: config('employees.portal.link_ttl_days', 30)),
            'stall_days' => Attention::stallDays($settings),
            'setup_completed_at' => CasePresenter::iso($settings->setup_completed_at),
            'sample_loaded' => $settings->sample_loaded_at !== null,
            'ai_available' => EmployeesOverview::aiAvailable(),
            'messaging' => [
                'sms' => self::smsAvailable((int) $workspace->id),
                'email' => true,
                'whatsapp' => 'link',
            ],
            'pension_funds' => CasePresenter::pensionFunds(),
            'catalog_seeded' => $settings->catalog_seeded_at !== null,
        ];
    }

    private static function smsAvailable(int $workspaceId): bool
    {
        try {
            return MessageDispatcher::make()->canDeliver(OutboundMessage::CHANNEL_SMS, $workspaceId);
        } catch (Throwable) {
            return false;
        }
    }
}
