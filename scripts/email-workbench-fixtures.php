<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailPreference;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Database\Factories\FormFactory;
use Dotenv\Dotenv;
use Illuminate\Foundation\Application;
use Illuminate\Mail\Transport\LogTransport;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

final class EmailWorkbenchFixtureRefusal extends RuntimeException
{
}

final class EmailWorkbenchFixtures
{
    private const USER_KEYS = ['eligible', 'opted_out', 'blocked', 'creator', 'teammate', 'deleted_form', 'partial_form'];
    private const FORM_KEYS = ['creator', 'deleted_form', 'partial_form'];
    private const TABLES = [
        'users' => 'users',
        'workspaces' => 'workspaces',
        'memberships' => 'user_workspace',
        'forms' => 'forms',
        'submissions' => 'form_submissions',
        'preferences' => 'email_preferences',
    ];

    public static function bootstrap(): Application
    {
        $api = dirname(__DIR__).'/api';
        if (! is_file($api.'/.env.codex') || is_link($api.'/.env.codex')) {
            throw new EmailWorkbenchFixtureRefusal('A regular api/.env.codex file is required; no other environment file is allowed.');
        }

        // Load this one file explicitly. The normal environment bootstrapper
        // also searches APP_ENV variants and can silently use cached .env data.
        Dotenv::createUnsafeMutable($api, '.env.codex')->load();
        $_ENV['APP_BASE_PATH'] = $api;
        $nonce = bin2hex(random_bytes(12));
        foreach (['APP_CONFIG_CACHE', 'APP_ROUTES_CACHE', 'APP_EVENTS_CACHE'] as $key) {
            $value = 'storage/framework/cache/email-workbench-'.$nonce.'-'.$key.'.php';
            putenv($key.'='.$value);
            $_ENV[$key] = $_SERVER[$key] = $value;
        }

        $app = require $api.'/bootstrap/app.php';
        $app->useEnvironmentPath($api)->loadEnvironmentFrom('.env.codex');
        $app->afterBootstrapping(\Illuminate\Foundation\Bootstrap\LoadConfiguration::class, function (Application $app): void {
            $app->make('config')->set([
                'sentry.dsn' => null,
                'logging.default' => 'null',
                'audit.enabled' => false,
            ]);
        });
        $app->bootstrapWith([
            \Illuminate\Foundation\Bootstrap\LoadConfiguration::class,
            \Illuminate\Foundation\Bootstrap\HandleExceptions::class,
            \Illuminate\Foundation\Bootstrap\RegisterFacades::class,
            \Illuminate\Foundation\Bootstrap\SetRequestForConsole::class,
            \Illuminate\Foundation\Bootstrap\RegisterProviders::class,
            \Illuminate\Foundation\Bootstrap\BootProviders::class,
        ]);

        return $app;
    }

    public static function assertSafeEnvironment(): string
    {
        if (! app()->environment('codex') || config('app.env') !== 'codex') {
            throw new EmailWorkbenchFixtureRefusal('Refusing writes outside APP_ENV=codex.');
        }
        $connection = DB::connection();
        $database = $connection->getDatabaseName();
        if ($connection->getDriverName() !== 'pgsql' || ! preg_match('/^opnform_codex_[0-9]+$/D', $database)) {
            throw new EmailWorkbenchFixtureRefusal('Refusing writes outside an opnform_codex_<number> PostgreSQL database.');
        }
        $mailers = [config('mail.default')];
        foreach (['lifecycle', 'marketing'] as $category) {
            $mailers[] = app(\App\Service\Email\EmailTemplateTransport::class)->mailerName($category);
        }
        foreach (array_unique($mailers) as $mailer) {
            if (! Mail::mailer($mailer)->getSymfonyTransport() instanceof LogTransport) {
                throw new EmailWorkbenchFixtureRefusal('Refusing writes: every effective fixture mailer must use LogTransport.');
            }
        }
        if ($connection->scalar('select current_database()') !== $database) {
            throw new EmailWorkbenchFixtureRefusal('The connected database does not match the guarded database name.');
        }

        return $database;
    }

    public static function manifestPath(string $argument): string
    {
        $root = dirname(__DIR__);
        $candidate = str_starts_with($argument, '/') ? $argument : getcwd().'/'.$argument;
        $parent = realpath(dirname($candidate));
        if ($parent === false || ($parent !== $root && ! str_starts_with($parent, $root.'/'))
            || ! str_ends_with(basename($candidate), '.json') || is_link($candidate)) {
            throw new EmailWorkbenchFixtureRefusal('Use a .json manifest in an existing directory inside this checkout, not a symlink.');
        }
        $absolute = $parent.'/'.basename($candidate);
        $relative = substr($absolute, strlen($root) + 1);
        if (! chdir($root)) {
            throw new EmailWorkbenchFixtureRefusal('Could not select the fixture checkout.');
        }

        return $relative;
    }

    public function create(string $path, string $database): array
    {
        if (file_exists($path) || is_link($path)) {
            throw new EmailWorkbenchFixtureRefusal('The manifest already exists; it will never be overwritten.');
        }
        $handle = @fopen($path, 'x');
        if ($handle === false) {
            throw new EmailWorkbenchFixtureRefusal('Could not exclusively create the manifest.');
        }
        chmod($path, 0600);
        try {
            if (! flock($handle, LOCK_EX)) {
                throw new EmailWorkbenchFixtureRefusal('Could not lock the new manifest.');
            }

            return $this->withoutSideEffects(fn () => DB::transaction(function () use ($handle, $database): array {
                $manifest = $this->provision($database);
                $json = json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n";
                if (fwrite($handle, $json) !== strlen($json) || ! fflush($handle) || ! fsync($handle)) {
                    throw new EmailWorkbenchFixtureRefusal('Manifest persistence failed; the fixture transaction will not commit.');
                }

                // Persist the complete ownership record before committing DB
                // rows. A failed/ambiguous commit leaves this record for cleanup.
                return $manifest;
            }));
        } finally {
            fclose($handle);
        }
    }

    public function read(string $path): array
    {
        if (! is_file($path) || is_link($path) || filesize($path) > 1024 * 1024) {
            throw new EmailWorkbenchFixtureRefusal('A regular fixture manifest smaller than 1 MiB is required.');
        }
        try {
            $manifest = json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new EmailWorkbenchFixtureRefusal('The fixture manifest is not valid JSON.');
        }
        if (! is_array($manifest)) {
            throw new EmailWorkbenchFixtureRefusal('The fixture manifest must be a JSON object.');
        }

        return $manifest;
    }

    public function cleanup(array $manifest, string $database): array
    {
        $this->validateManifest($manifest, $database);

        return DB::transaction(function () use ($manifest): array {
            $owned = [];
            foreach (self::TABLES as $key => $table) {
                $owned[$table] = array_column($manifest[$key], 'id');
                DB::table($table)->whereIn('id', $owned[$table])->orderBy('id')->lockForUpdate()->get();
            }
            $this->validateOwnership($manifest);
            $owned += $this->ownedLedgerRows($manifest);
            $this->refuseUnexpectedReferences($owned);
            $deleted = [];

            // Query-builder deletes deliberately avoid User/Workspace model
            // hooks that can transfer ownership or delete unrecorded content.
            foreach (['email_message_events', 'email_messages', 'form_submissions', 'forms', 'email_preferences', 'user_workspace', 'workspaces', 'users'] as $table) {
                $deleted[$table] = DB::table($table)->whereIn('id', $owned[$table])->delete();
            }

            return $deleted;
        });
    }

    private function provision(string $database): array
    {
        $prefix = 'email-workbench-'.bin2hex(random_bytes(10));
        $manifest = [
            'schema_version' => 1,
            'database' => $database,
            'prefix' => $prefix,
            'created_at' => now()->toIso8601String(),
            'users' => [],
            'workspaces' => [],
            'memberships' => [],
            'forms' => [],
            'submissions' => [],
            'preferences' => [],
        ];
        $users = [];
        foreach (self::USER_KEYS as $key) {
            $user = User::factory()->create([
                'name' => $prefix.' '.$key,
                'email' => $prefix.'.'.$key.'@example.test',
                'password' => bcrypt(Str::random(48)),
                'blocked_at' => $key === 'blocked' ? now() : null,
                'meta' => ['email_workbench_fixture' => $prefix],
            ]);
            $users[$key] = $user;
            $manifest['users'][$key] = $user->only(['id', 'name', 'email']);
        }
        foreach (['lifecycle', 'marketing'] as $category) {
            $preference = EmailPreference::create([
                'user_id' => $users['opted_out']->id, 'topic' => $category,
                'subscribed' => false, 'source' => $prefix,
            ]);
            $manifest['preferences'][] = $preference->only(['id', 'user_id', 'topic', 'source']);
        }
        foreach (self::FORM_KEYS as $key) {
            $workspace = Workspace::factory()->create([
                'name' => $prefix.' '.$key,
                'settings' => ['email_workbench_fixture' => $prefix],
            ]);
            $workspace->users()->attach($users[$key]->id, ['role' => 'admin']);
            if ($key === 'creator') {
                $workspace->users()->attach($users['teammate']->id, ['role' => 'user']);
            }
            $manifest['workspaces'][$key] = $workspace->only(['id', 'name']);
            foreach (DB::table('user_workspace')->where('workspace_id', $workspace->id)->orderBy('id')->get() as $membership) {
                $manifest['memberships'][] = [
                    'id' => (int) $membership->id,
                    'workspace_id' => (int) $membership->workspace_id,
                    'user_id' => (int) $membership->user_id,
                    'role' => $membership->role,
                ];
            }
            $form = FormFactory::new()->createdBy($users[$key])->forWorkspace($workspace)->withProperties([])->create([
                'title' => $prefix.' '.$key,
                'description' => 'Owned codex email workbench fixture.',
                'tags' => [$prefix],
                'visibility' => 'draft',
            ]);
            if ($key === 'deleted_form') {
                $form->delete();
            } elseif ($key === 'partial_form') {
                $submission = $form->submissions()->create([
                    'status' => FormSubmission::STATUS_PARTIAL,
                    'public_id' => (string) Str::uuid(),
                    'data' => [],
                    'meta' => ['email_workbench_fixture' => $prefix],
                ]);
                $manifest['submissions'][] = $submission->only(['id', 'form_id', 'public_id', 'status']);
            }
            $manifest['forms'][$key] = $form->only(['id', 'workspace_id', 'creator_id', 'title', 'slug']);
        }
        // Expectations describe the authored setup, never a resolver result.
        $manifest['expected'] = [
            'no_forms' => array_map(fn ($key) => $users[$key]->id, ['eligible', 'opted_out', 'blocked', 'teammate', 'deleted_form']),
            'eligible_no_forms' => array_map(fn ($key) => $users[$key]->id, ['eligible', 'teammate', 'deleted_form']),
            'eligible_categories' => ['lifecycle', 'marketing'],
        ];

        return $manifest;
    }

    private function withoutSideEffects(callable $callback): mixed
    {
        $before = config()->getMany(['audit.enabled', 'email.automations.enabled', 'email.recovery.enabled']);
        config(['audit.enabled' => false, 'email.automations.enabled' => false, 'email.recovery.enabled' => false]);
        try {
            // Unlike Model::withoutEvents(), this retains eloquent.creating
            // UUID/slug hooks while suppressing registration and form journeys.
            return Event::fakeFor($callback, [
                fn (string $event) => str_starts_with($event, 'App\\Events\\')
                    || str_starts_with($event, 'Illuminate\\Auth\\Events\\'),
            ]);
        } finally {
            config($before);
        }
    }

    private function validateManifest(array $manifest, string $database): void
    {
        if (($manifest['schema_version'] ?? null) !== 1 || ($manifest['database'] ?? null) !== $database
            || ! preg_match('/^opnform_codex_[0-9]+$/D', $database)
            || ! is_string($manifest['prefix'] ?? null)
            || ! preg_match('/^email-workbench-[a-f0-9]{20}$/D', $manifest['prefix'])) {
            throw new EmailWorkbenchFixtureRefusal('Manifest version, database, or ownership prefix does not match.');
        }
        foreach (['users' => self::USER_KEYS, 'workspaces' => self::FORM_KEYS, 'forms' => self::FORM_KEYS] as $key => $keys) {
            if (! is_array($manifest[$key] ?? null) || array_keys($manifest[$key]) !== $keys) {
                throw new EmailWorkbenchFixtureRefusal('The manifest fixture keys are incomplete or unexpected.');
            }
        }
        foreach (['memberships' => 4, 'submissions' => 1, 'preferences' => 2] as $key => $count) {
            if (! is_array($manifest[$key] ?? null) || ! array_is_list($manifest[$key]) || count($manifest[$key]) !== $count) {
                throw new EmailWorkbenchFixtureRefusal('The manifest owned records are incomplete or unexpected.');
            }
        }
        foreach (self::TABLES as $key => $table) {
            $ids = [];
            foreach ($manifest[$key] as $row) {
                if (! is_array($row) || ! is_int($row['id'] ?? null) || $row['id'] < 1 || in_array($row['id'], $ids, true)) {
                    throw new EmailWorkbenchFixtureRefusal('Every owned record requires a distinct positive integer ID.');
                }
                $ids[] = $row['id'];
            }
        }
    }

    private function validateOwnership(array $manifest): void
    {
        $prefix = $manifest['prefix'];
        foreach ($manifest['users'] as $key => $identity) {
            $expected = ['name' => $prefix.' '.$key, 'email' => $prefix.'.'.$key.'@example.test'];
            if (array_intersect_key($identity, $expected) !== $expected) {
                throw new EmailWorkbenchFixtureRefusal('A manifest user does not have the exact synthetic identity.');
            }
            $this->assertRow('users', $identity['id'], $expected, 'meta', $prefix);
        }
        foreach ($manifest['workspaces'] as $key => $workspace) {
            $this->assertRow('workspaces', $workspace['id'], ['name' => $prefix.' '.$key], 'settings', $prefix);
            $form = $manifest['forms'][$key];
            $expected = [
                'workspace_id' => $workspace['id'], 'creator_id' => $manifest['users'][$key]['id'],
                'title' => $prefix.' '.$key, 'slug' => $form['slug'] ?? null,
            ];
            if (! is_string($expected['slug']) || ! str_starts_with($expected['slug'], $prefix.'-')) {
                throw new EmailWorkbenchFixtureRefusal('A form has lost its owned slug.');
            }
            $this->assertRow('forms', $form['id'], $expected);
        }
        $expectedMembers = [
            [$manifest['workspaces']['creator']['id'], $manifest['users']['creator']['id'], 'admin'],
            [$manifest['workspaces']['creator']['id'], $manifest['users']['teammate']['id'], 'user'],
            [$manifest['workspaces']['deleted_form']['id'], $manifest['users']['deleted_form']['id'], 'admin'],
            [$manifest['workspaces']['partial_form']['id'], $manifest['users']['partial_form']['id'], 'admin'],
        ];
        foreach ($manifest['memberships'] as $index => $member) {
            $expected = array_combine(['workspace_id', 'user_id', 'role'], $expectedMembers[$index]);
            $this->assertRow('user_workspace', $member['id'], $expected);
        }
        foreach ($manifest['preferences'] as $index => $preference) {
            $this->assertRow('email_preferences', $preference['id'], [
                'user_id' => $manifest['users']['opted_out']['id'],
                'topic' => ['lifecycle', 'marketing'][$index],
                'source' => $prefix,
            ]);
        }
        $submission = $manifest['submissions'][0];
        $this->assertRow('form_submissions', $submission['id'], [
            'form_id' => $manifest['forms']['partial_form']['id'],
            'public_id' => $submission['public_id'] ?? null,
        ], 'meta', $prefix);
    }

    private function assertRow(string $table, int $id, array $expected, ?string $marker = null, ?string $prefix = null): void
    {
        $row = DB::table($table)->where('id', $id)->first();
        if ($row === null) {
            return;
        }
        foreach ($expected as $column => $value) {
            if ((string) ($row->{$column} ?? '') !== (string) $value) {
                throw new EmailWorkbenchFixtureRefusal('Ownership mismatch in '.$table.'; no fixture records were deleted.');
            }
        }
        if ($marker !== null) {
            $metadata = json_decode((string) ($row->{$marker} ?? ''), true);
            if (($metadata['email_workbench_fixture'] ?? null) !== $prefix) {
                throw new EmailWorkbenchFixtureRefusal('Missing ownership marker in '.$table.'; no fixture records were deleted.');
            }
        }
    }

    private function ownedLedgerRows(array $manifest): array
    {
        $identities = array_column($manifest['users'], 'id', 'email');
        // Select either identity half so a mismatched user/address cannot
        // silently escape validation. Never discover ownership by LIKE prefix.
        $messages = DB::table('email_messages')
            ->where(fn ($query) => $query->whereIn('user_id', array_values($identities))->orWhereIn('to_email', array_keys($identities)))
            ->orderBy('id')->lockForUpdate()->get();
        $ids = $messages->pluck('id')->all();
        $uuids = $messages->pluck('uuid')->all();
        $broadcastIds = [];
        foreach ($messages as $message) {
            if (! isset($identities[$message->to_email]) || (int) $message->user_id !== $identities[$message->to_email]) {
                throw new EmailWorkbenchFixtureRefusal('Unexpected email message recipient ownership; no fixture records were deleted.');
            }
            $key = $message->template_key;
            $prefix = $manifest['prefix'];
            if (! is_string($key) || ! (
                (str_starts_with($key, 'e2e.') && strlen($key) > 4)
                || $key === $prefix
                || ((str_starts_with($key, $prefix.'.') || str_starts_with($key, $prefix.'-')) && strlen($key) > strlen($prefix) + 1)
            )) {
                throw new EmailWorkbenchFixtureRefusal('Email message template_key must be test-only e2e. or the exact fixture prefix.');
            }
            if (! in_array($message->provider, ['log', 'array'], true)
                || ($message->mailer !== null && ! in_array($message->mailer, ['log', 'array'], true))) {
                throw new EmailWorkbenchFixtureRefusal('Email message lacks unambiguous non-delivering provider/mailer evidence.');
            }
            if ($message->email_automation_run_id !== null) {
                throw new EmailWorkbenchFixtureRefusal('Remove email message automation links before fixture cleanup.');
            }
            if ($message->source_type !== null || $message->source_id !== null) {
                if ($message->source_type !== EmailBroadcast::class || (int) $message->source_id < 1) {
                    throw new EmailWorkbenchFixtureRefusal('Unexpected email message source; no fixture records were deleted.');
                }
                $broadcastIds[] = $message->source_id;
            }
            $this->validateLedgerMetadata($message->metadata, $message->to_email, $uuids);
        }
        if (DB::table('email_broadcasts')->whereIn('id', $broadcastIds)->exists()) {
            throw new EmailWorkbenchFixtureRefusal('Remove referencing browser campaigns before fixture cleanup.');
        }
        foreach (['email_broadcast_recipients', 'email_automation_runs'] as $table) {
            if (DB::table($table)->whereIn('email', array_keys($identities))->exists()) {
                throw new EmailWorkbenchFixtureRefusal('Unexpected related records in '.$table.'; remove owned browser artifacts explicitly before cleanup.');
            }
        }
        foreach (['email_messages' => 'id', 'email_message_events' => 'email_message_id'] as $table => $owner) {
            if (DB::table($table)->whereNotIn($owner, $ids)->whereIn('metadata->resend_of', $uuids)->exists()) {
                throw new EmailWorkbenchFixtureRefusal('An unowned email ledger record references a fixture resend source.');
            }
        }
        $events = DB::table('email_message_events')->whereIn('email_message_id', $ids)->orderBy('id')->lockForUpdate()->get();
        $emails = $messages->pluck('to_email', 'id')->all();
        foreach ($events as $event) {
            $this->validateLedgerMetadata($event->metadata, $emails[$event->email_message_id], $uuids);
        }

        return ['email_messages' => $ids, 'email_message_events' => $events->pluck('id')->all()];
    }

    private function validateLedgerMetadata(?string $raw, string $email, array $ownedUuids): void
    {
        try {
            $metadata = $raw === null ? [] : json_decode($raw, true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new EmailWorkbenchFixtureRefusal('Invalid email ledger metadata; no fixture records were deleted.');
        }
        if (! is_array($metadata)) {
            throw new EmailWorkbenchFixtureRefusal('Unknown email ledger metadata ownership.');
        }
        foreach (['provider', 'mailer'] as $field) {
            if (isset($metadata[$field]) && ! in_array($metadata[$field], ['log', 'array'], true)) {
                throw new EmailWorkbenchFixtureRefusal('Email ledger metadata contains unknown or delivering provider/mailer evidence.');
            }
        }
        if (isset($metadata['resend_of']) && ! in_array($metadata['resend_of'], $ownedUuids, true)) {
            throw new EmailWorkbenchFixtureRefusal('Email ledger metadata references an unowned resend source.');
        }
        $recipients = $metadata['recipients'] ?? [];
        if (! is_array($recipients) || array_diff(array_keys($recipients), ['to', 'cc', 'bcc']) !== []) {
            throw new EmailWorkbenchFixtureRefusal('Unknown email ledger recipient metadata.');
        }
        foreach ($recipients as $addresses) {
            if (! is_array($addresses) || ! array_is_list($addresses)) {
                throw new EmailWorkbenchFixtureRefusal('Unknown email ledger recipient metadata.');
            }
            foreach ($addresses as $address) {
                if ($address !== $email) {
                    throw new EmailWorkbenchFixtureRefusal('Email ledger metadata contains an unowned additional recipient.');
                }
            }
        }
    }

    private function refuseUnexpectedReferences(array $owned): void
    {
        $schema = DB::connection()->getSchemaBuilder();
        foreach ($schema->getTableListing() as $table) {
            // Several older content tables have owner columns without FKs.
            // Check those too instead of mistaking missing constraints for
            // permission to orphan unexpected workspace content.
            $guessed = array_intersect_key([
                'workspace_id' => 'workspaces', 'form_id' => 'forms',
                'form_submission_id' => 'form_submissions',
                'user_id' => 'users', 'creator_id' => 'users',
                'email_message_id' => 'email_messages',
                'email_message_event_id' => 'email_message_events',
            ], array_flip($schema->getColumnListing($table)));
            $declared = [];
            foreach ($schema->getForeignKeys($table) as $foreign) {
                $parent = Str::afterLast($foreign['foreign_table'], '.');
                foreach ($foreign['foreign_columns'] as $index => $column) {
                    if ($column !== 'id') {
                        continue;
                    }
                    $declared[$foreign['columns'][$index]] = $parent;
                }
            }
            // A declared foreign key names the real parent, so it wins over the
            // column-name guess: mcp_oauth_access_tokens.user_id references
            // mcp_oauth_principals, and matching it against integer user ids
            // asks Postgres to read those ids as uuids.
            $references = array_filter(
                array_merge($guessed, $declared),
                static fn ($parent) => isset($owned[$parent])
            );
            foreach ($references as $column => $parent) {
                $query = DB::table($table)->whereIn($column, $owned[$parent]);
                $child = Str::afterLast($table, '.');
                if (isset($owned[$child])) {
                    $query->whereNotIn('id', $owned[$child]);
                }
                if ($query->exists()) {
                    throw new EmailWorkbenchFixtureRefusal('Unexpected related records in '.$child.'; remove owned browser artifacts explicitly before cleanup.');
                }
            }
        }
    }
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    try {
        if (PHP_SAPI !== 'cli' || count($argv) !== 3 || ! in_array($argv[1], ['create', 'cleanup'], true)) {
            throw new EmailWorkbenchFixtureRefusal('Usage: php scripts/email-workbench-fixtures.php create|cleanup <manifest.json>');
        }
        if (! chdir(dirname(__DIR__))) {
            throw new EmailWorkbenchFixtureRefusal('Could not select the fixture checkout.');
        }
        require 'api/vendor/autoload.php';
        EmailWorkbenchFixtures::bootstrap();
        $database = EmailWorkbenchFixtures::assertSafeEnvironment();
        $path = EmailWorkbenchFixtures::manifestPath($argv[2]);
        $fixtures = new EmailWorkbenchFixtures();
        if ($argv[1] === 'create') {
            if (! DB::connection()->getSchemaBuilder()->hasColumns('email_broadcasts', ['dispatch_snapshot', 'uncertain_count'])) {
                throw new EmailWorkbenchFixtureRefusal('Apply 2026_09_12_100000_add_email_broadcast_dispatch_snapshot.php to codex before creating fixtures.');
            }
            $manifest = $fixtures->create($path, $database);
            $result = ['created' => array_map('count', array_intersect_key($manifest, array_flip([
                'users', 'workspaces', 'memberships', 'forms', 'submissions', 'preferences',
            ])))];
        } else {
            $manifest = $fixtures->read($path);
            $result = ['deleted' => $fixtures->cleanup($manifest, $database)];
        }
        echo json_encode([
            'action' => $argv[1], 'database' => $database, 'prefix' => $manifest['prefix'],
            'manifest' => $path, 'manifest_retained' => true,
        ] + $result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n";
    } catch (Throwable $exception) {
        $message = $exception instanceof EmailWorkbenchFixtureRefusal
            ? $exception->getMessage()
            : 'Fixture operation failed ('.$exception::class.'); no credentials or database error details were printed.';
        fwrite(STDERR, $message."\n");
        exit(1);
    }
}
