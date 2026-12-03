<?php
// D1 template content hotfix (content-hotfix-2026-10-14): read-only check of
// what the API cannot show — the migrations' state, the rollback snapshots,
// and the shipped command's own dry runs (no lockForUpdate, no write). Emits
// only public system-template slugs, row ids, timestamps and command output.
// Runbook: docs/deployment/template-content-hotfix-2026-10-14.md. From the
// repository root:
//
//   infra/prod-readonly/run.sh docs/deployment/template-content-hotfix-2026-10-14/d1-verify-snippet.php <dir outside any checkout>

use Illuminate\Support\Facades\DB;

$file = resource_path('data/forms/templates/content-hotfix-2026-10-14.json');
$source = pathinfo($file, PATHINFO_FILENAME);
$slugs = array_column(json_decode((string) file_get_contents($file), true)['templates'] ?? [], 'slug');
emit('d1_file', ['source' => $source, 'entries' => count($slugs)]);

section('d1_migrations', fn () => DB::table('migrations')
    ->whereIn('migration', [
        '2026_10_14_180000_create_template_content_snapshots_table',
        '2026_10_14_180100_apply_template_content_hotfix',
    ])
    ->orderBy('migration')
    ->get(['migration', 'batch'])
    ->all());

section('d1_snapshots', fn () => DB::table('template_content_snapshots')
    ->where('source', $source)
    ->orderBy('id')
    ->get(['template_id', 'slug', 'created_at'])
    ->map(fn ($s) => ['template_id' => $s->template_id, 'slug' => $s->slug, 'created_at' => (string) $s->created_at])
    ->all());

section('d1_rows', fn () => DB::table('templates')
    ->whereIn('slug', $slugs)
    ->orderBy('id')
    ->get(['id', 'slug', 'creator_id', 'created_at', 'updated_at'])
    ->map(fn ($r) => [
        'id' => $r->id,
        'slug' => $r->slug,
        'system' => $r->creator_id === null,
        'unedited' => (string) $r->created_at === (string) $r->updated_at,
        'updated_at' => (string) $r->updated_at,
    ])
    ->all());

// After a good deploy: "Would update 0 template(s), unchanged 16, skipped 0." Once the D2 refresh
// (content-refresh-2026-10-16) has run: "Would update 6 template(s), unchanged 10, skipped 0."
section('d1_apply_dry_run', fn () => artisan_json('formy:apply-template-content', ['file' => $file, '--dry-run' => true]));
// After a good deploy: "Would restore 16 template(s), skipped 0." (the rollback is armed). Once D2 has
// run: "Would restore 10 template(s), skipped 6.", because D2's rows roll back to D1's copy first.
section('d1_rollback_dry_run', fn () => artisan_json('formy:apply-template-content', ['file' => $file, '--rollback' => true, '--dry-run' => true]));
