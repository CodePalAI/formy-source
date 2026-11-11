<?php

namespace App\Console\Commands;

use App\Service\Forms\SaveForLater\ResumeLinks;
use Illuminate\Console\Command;

/**
 * "שמירה והמשך אחר כך": delete drafts that existed only for an emailed link
 * once that link has stopped working, and link rows kept past their expiry
 * only so an old link could still say "expired".
 */
class PurgeResumeLinks extends Command
{
    protected $signature = 'forms:purge-resume-links';

    protected $description = 'Delete abandoned save-for-later drafts and old resume links';

    public function handle(ResumeLinks $links): int
    {
        $purged = $links->purge();
        $this->info("Deleted {$purged['drafts']} abandoned draft(s) and {$purged['links']} old resume link(s).");

        return self::SUCCESS;
    }
}
