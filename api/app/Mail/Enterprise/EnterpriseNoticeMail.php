<?php

namespace App\Mail\Enterprise;

use App\Mail\OpenFormMail;
use App\Mail\SalesDigestMail;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * A notice about an enterprise contract: a usage threshold crossed, a renewal
 * coming up, a quarterly report. Sent to the customer's admins and alert
 * contacts. The lines are plain text: escaped for the Markdown (HTML) body,
 * and sent as written in the plain-text part.
 */
class EnterpriseNoticeMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    /**
     * @param  list<string>  $lines
     * @param  list<array{disk: string, path: string, name: string, mime: string}>  $files
     */
    public function __construct(
        public string $subjectLine,
        public array $lines,
        public ?string $actionUrl = null,
        public ?string $actionLabel = null,
        public array $files = [],
    ) {
    }

    public function build()
    {
        $mail = $this
            ->markdown('mail.enterprise.notice', [
                'preheader' => $this->lines[0] ?? $this->subjectLine,
                'bodyLines' => array_map(static fn (string $line): string => SalesDigestMail::md($line), $this->lines),
            ])
            ->subject($this->subjectLine);

        foreach ($this->files as $file) {
            $mail->attachFromStorageDisk($file['disk'], $file['path'], $file['name'], ['mime' => $file['mime']]);
        }

        return $mail;
    }

    /**
     * The plain-text part is never read as Markdown, so the escapes the HTML
     * body needs would show there as stray backslashes ("21\.10\.2027").
     */
    protected function buildMarkdownText($viewData)
    {
        return parent::buildMarkdownText(array_merge($viewData, ['bodyLines' => $this->lines]));
    }
}
