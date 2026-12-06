<?php

declare(strict_types=1);

namespace App\Mail\Evidence\Admin;

use App\Mail\OpenFormMail;
use Illuminate\Contracts\Queue\ShouldQueue;

final class EvidenceAdminAlertMail extends OpenFormMail implements ShouldQueue
{
    public function __construct(public string $code, public array $context)
    {
        $this->locale = 'he';
    }

    public function build(): self
    {
        $subjectKey = 'evidence_admin.alerts.' . $this->code . '.subject';
        $subject = trans()->has($subjectKey)
            ? __($subjectKey, ['code' => $this->code])
            : __('evidence_admin.alerts.default.subject', ['code' => $this->code]);

        return $this->markdown('emails.evidence.admin.alert', [
            'alert' => trans()->has('evidence_admin.alerts.' . $this->code . '.title') ? $this->code : 'default',
            'code' => $this->code,
            'context' => $this->context,
        ])->subject($subject);
    }
}
