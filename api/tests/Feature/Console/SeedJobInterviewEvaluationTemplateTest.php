<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * 2026_12_01_070100_seed_job_interview_evaluation_template: the 41st local
 * template production never seeded, held until its related list stopped naming
 * a slug with no content file and no row. See
 * docs/deployment/template-content-refresh-2026-11-16.md, "Job interview evaluation seed".
 */
const JOB_INTERVIEW_SEED_SLUG = 'job-interview-evaluation-form-template';

function jobInterviewSeedMigration(): object
{
    return require database_path('migrations/2026_12_01_070100_seed_job_interview_evaluation_template.php');
}

/** Records every Log::info line from here on into $lines. */
function jobInterviewSeedCaptureLog(array &$lines): void
{
    Log::shouldReceive('info')->andReturnUsing(function (string $message) use (&$lines) {
        $lines[] = $message;
    });
}

it('names only the job interview evaluation, a local template whose related slugs all have content files', function () {
    $files = app(TemplateContentFiles::class);
    $record = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', JOB_INTERVIEW_SEED_SLUG);

    expect(jobInterviewSeedMigration()::SLUGS)->toBe([JOB_INTERVIEW_SEED_SLUG])
        ->and($files->isOwned(JOB_INTERVIEW_SEED_SLUG))->toBeFalse()
        ->and($record)->not->toBeNull()
        ->and($record['related_templates'])->toBe(['job-application-form-template', 'employee-performance-appraisal-form-template'])
        ->and($record['description'])->not->toContain('הבינלאומית');
    foreach ($record['related_templates'] as $related) {
        expect($files->content($related))->not->toBeNull($related);
    }
});

it('inserts the row as its fallback without touching any other row, and never replaces it', function () {
    DB::table('templates')->where('slug', JOB_INTERVIEW_SEED_SLUG)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $this->getJson('/templates/' . JOB_INTERVIEW_SEED_SLUG)->assertNotFound();

    $lines = [];
    jobInterviewSeedCaptureLog($lines);
    jobInterviewSeedMigration()->up();

    expect($lines)->toBe(['Template seed: Seeded 1 template(s), skipped 0 already present.'])
        ->and(DB::table('templates')->where('slug', '!=', JOB_INTERVIEW_SEED_SLUG)->orderBy('id')->get()->toArray())->toEqual($existing);
    $record = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', JOB_INTERVIEW_SEED_SLUG);
    $row = DB::table('templates')->where('slug', JOB_INTERVIEW_SEED_SLUG)->first();
    expect($row->name)->toBe($record['name'])
        ->and($row->description)->toBe($record['description'])
        ->and($row->creator_id)->toBeNull()
        ->and((bool) $row->publicly_listed)->toBeTrue()
        ->and((string) $row->created_at)->toBe((string) $row->updated_at)
        ->and(json_decode($row->related_templates, true))->toBe($record['related_templates'])
        ->and(json_decode($row->structure, true))->toEqual($record['structure']);
    $this->getJson('/templates/' . JOB_INTERVIEW_SEED_SLUG)
        ->assertSuccessful()
        ->assertJsonPath('slug', JOB_INTERVIEW_SEED_SLUG)
        ->assertJsonPath('related_templates', $record['related_templates']);

    // A second run, and down(), change nothing; an editorial change survives.
    DB::table('templates')->where('slug', JOB_INTERVIEW_SEED_SLUG)->update(['name' => 'Editorial name']);
    $seeded = DB::table('templates')->orderBy('id')->get()->toArray();
    $lines = [];
    $migration = jobInterviewSeedMigration();
    $migration->up();
    $migration->down();
    expect($lines)->toBe(['Template seed: Nothing to seed: 1 template(s) already present.'])
        ->and(DB::table('templates')->orderBy('id')->get()->toArray())->toEqual($seeded);
});

it('fails the migration when its seed command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->with(SeedLocalTemplatesCommand::class, ['--only' => JOB_INTERVIEW_SEED_SLUG], Mockery::type(BufferedOutput::class))
        ->andReturn(1);

    expect(fn () => jobInterviewSeedMigration()->up())
        ->toThrow(RuntimeException::class, 'Job interview evaluation template seeding failed.');
});
