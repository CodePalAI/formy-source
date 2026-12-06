<?php

namespace Tests\Postgres;

use App\Enums\SettingsKey;
use App\Http\Controllers\Admin\Backoffice\EmailMessageController;
use App\Models\Email\EmailMessage;
use App\Models\Setting;
use App\Service\Email\EmailDeliverabilityGuard;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\TestCase;

class EmailStartupTest extends TestCase
{
    protected function tearDown(): void
    {
        HandleExceptions::flushState($this);
        parent::tearDown();
    }

    public function test_email_startup_and_reporting_with_an_existing_ledger(): void
    {
        $app = require __DIR__.'/../../bootstrap/app.php';
        $app->make(Kernel::class)->bootstrap();

        $this->assertSame('local', $app->environment());
        $this->assertSame('127.0.0.1', DB::connection()->getConfig('host'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        Mail::fake();

        // Use the CI job's migrated database without refreshing its schema or
        // relaxing the normal suite's SQLite-only database safety guard.
        DB::beginTransaction();
        try {
            EmailMessage::factory()->delivered()->count(2)->create();
            EmailMessage::factory()->bounced()->create();
            EmailMessage::factory()->suppressed()->create();

            $snapshot = app(EmailDeliverabilityGuard::class)->snapshot();
            $this->assertSame(3, $snapshot['attempted']);
            $this->assertSame(1, $snapshot['bounced']);

            $summary = app(EmailMessageController::class)
                ->summary(Request::create('/admin/emails/summary'))
                ->getData(true);
            $this->assertSame(4, $summary['total']);
            $this->assertSame(3, $summary['attempted']);
            $this->assertSame(2, $summary['counts']['delivered']);

            $exit = Artisan::call('email:bootstrap', ['--activate' => true, '--no-interaction' => true]);
            $this->assertSame(0, $exit, Artisan::output());
            $this->assertNotNull(Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION));
            $this->assertSame(4, EmailMessage::count());
            Mail::assertNothingOutgoing();
        } finally {
            DB::rollBack();
            $app->flush();
        }
    }
}
