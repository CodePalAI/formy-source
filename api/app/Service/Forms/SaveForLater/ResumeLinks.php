<?php

namespace App\Service\Forms\SaveForLater;

use App\Mail\Forms\ResumeLinkMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormResumeLink;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\DeleteFormSubmission;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

/**
 * "שמירה והמשך אחר כך": the emailed links that reopen a respondent's saved
 * draft on any device.
 *
 * The draft is an ordinary partial response. What is particular to the link
 * lives here: a draft has one live link at a time; the token is seen only by
 * the mail that carries it (the table keeps a hash); the address is kept
 * encrypted and wiped once the draft is sent; mail limits stop a form being
 * used to flood somebody's inbox; and a draft that only its link kept alive
 * is purged once the link is gone.
 */
final class ResumeLinks
{
    public const STATUS_OPEN = 'open';

    public const STATUS_EXPIRED = 'expired';

    public const STATUS_REPLACED = 'replaced';

    public const STATUS_REVOKED = 'revoked';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_UNAVAILABLE = 'unavailable';

    private const PURGE_BATCH = 500;

    public function __construct(private readonly DeleteFormSubmission $deleter)
    {
    }

    public static function ttlDays(): int
    {
        return max(1, (int) config('formy.save_for_later.link_ttl_days', 30));
    }

    /**
     * A drawn signature, and the stamp under it, is captured again when the
     * respondent sends. A draft never keeps one, on any path that writes it.
     */
    public static function withoutSignatures(Form $form, array $answers): array
    {
        foreach ($form->properties ?? [] as $field) {
            $id = $field['id'] ?? null;
            if (($field['type'] ?? null) === 'signature' && is_string($id) && array_key_exists($id, $answers)) {
                $answers[$id] = null;
            }
        }
        unset($answers['signature_stamps']);

        return $answers;
    }

    public static function formHasSignature(Form $form): bool
    {
        return collect($form->properties ?? [])->contains(fn ($field) => ($field['type'] ?? null) === 'signature');
    }

    public static function draftHasFiles(Form $form, FormSubmission $draft): bool
    {
        $data = $draft->data ?? [];
        foreach ($form->properties ?? [] as $field) {
            $id = $field['id'] ?? null;
            if (!is_string($id) || empty($data[$id])) {
                continue;
            }
            if (($field['type'] ?? null) === 'files' || (($field['type'] ?? null) === 'url' && ($field['file_upload'] ?? false))) {
                return true;
            }
        }

        return false;
    }

    /** Whether a background write to this draft must leave signatures out. */
    public static function draftIsLinked(Form $form, string $publicId): bool
    {
        return FormResumeLink::query()
            ->where('form_id', $form->id)
            ->whereHas('submission', fn ($draft) => $draft->where('public_id', $publicId))
            ->live()
            ->exists();
    }

    /**
     * The shape the saved step belongs to: the form's fields and page breaks,
     * in order. A step is restored only into the same shape; a change of
     * wording or colour leaves it, a moved or removed page does not.
     */
    public static function layoutOf(Form $form): string
    {
        $shape = array_map(
            fn ($field) => (is_array($field) ? ($field['id'] ?? '') . ':' . ($field['type'] ?? '') : ''),
            array_values($form->properties ?? []),
        );

        return substr(hash('sha256', implode("\n", $shape)), 0, 16);
    }

    /**
     * The token rides in the fragment, which a browser never sends: it stays
     * out of every request line, access log and Referer on the way to the
     * page, and a mail scanner that fetches the link opens nothing. The page
     * reads it, takes it out of the address bar, and trades it by POST.
     */
    public static function resumeUrl(Form $form, string $token): string
    {
        return $form->share_url . '#resume=' . $token;
    }

    public static function sameAddress(?string $a, ?string $b): bool
    {
        return $a !== null && $b !== null && Str::lower(trim($a)) === Str::lower(trim($b));
    }

    public function liveLinkFor(?FormSubmission $draft): ?FormResumeLink
    {
        return $draft === null ? null : $draft->resumeLinks()->live()->latest()->first();
    }

    /**
     * Whether saving would email a link: a first save, a new address, or the
     * respondent asked for the mail again. Saving again to the address the
     * live link went to only moves that link along.
     */
    public function wouldMail(?FormSubmission $draft, string $email, bool $resend): bool
    {
        if ($resend) {
            return true;
        }
        $live = $this->liveLinkFor($draft);

        return $live === null || !self::sameAddress($live->email, $email);
    }

    /**
     * Seconds until another link may be mailed, or null when one may go now.
     * Counted per address, per network address and per form, so neither one
     * inbox nor one form can be turned into a mail cannon.
     */
    public function mailRetryAfter(Form $form, string $email, ?string $ip): ?int
    {
        $wait = 0;
        foreach ($this->limits($form, $email, $ip) as $key => $max) {
            if (RateLimiter::tooManyAttempts($key, $max)) {
                $wait = max($wait, RateLimiter::availableIn($key), 1);
            }
        }

        return $wait > 0 ? $wait : null;
    }

    private function recordMail(Form $form, string $email, ?string $ip): void
    {
        foreach (array_keys($this->limits($form, $email, $ip)) as $key) {
            RateLimiter::hit($key, 3600);
        }
    }

    /** @return array<string, int> */
    private function limits(Form $form, string $email, ?string $ip): array
    {
        $config = (array) config('formy.save_for_later', []);
        $limits = [
            'save-for-later:email:' . hash('sha256', Str::lower(trim($email))) => (int) ($config['per_email_per_hour'] ?? 5),
            'save-for-later:form:' . $form->id => (int) ($config['per_form_per_hour'] ?? 300),
        ];
        if ($ip !== null && $ip !== '') {
            $limits['save-for-later:ip:' . $ip] = (int) ($config['per_ip_per_hour'] ?? 60);
        }

        return array_filter($limits, fn (int $max) => $max > 0);
    }

    /**
     * Point the draft's link at this address and place, and mail it when
     * {@see wouldMail()} says so. A new link replaces any other live one, so
     * a link sent to a mistyped address stops working the moment the
     * respondent saves to the right one.
     *
     * @param  array{page?: int|null, history?: array<int, int>|null}  $position
     * @return array{link: FormResumeLink, mailed: bool}
     */
    public function issue(
        Form $form,
        FormSubmission $draft,
        string $email,
        array $position,
        bool $resend,
        string $locale,
        ?string $ip,
    ): array {
        $email = trim($email);
        $position = [
            'page' => isset($position['page']) ? (int) $position['page'] : null,
            'history' => array_values(array_map('intval', $position['history'] ?? [])),
            'layout' => self::layoutOf($form),
        ];
        $expiresAt = now()->addDays(self::ttlDays());

        $issued = DB::transaction(function () use ($form, $draft, $email, $position, $resend, $expiresAt): array {
            $live = $draft->resumeLinks()->live()->latest()->lockForUpdate()->get();
            $current = $live->first();
            if ($current !== null && !$resend && self::sameAddress($current->email, $email)) {
                $current->forceFill(['position' => $position, 'expires_at' => $expiresAt])->save();

                return ['link' => $current, 'token' => null];
            }

            $previous = $draft->resumeLinks()->latest()->first();
            foreach ($live as $old) {
                $old->forceFill(['revoked_at' => now(), 'revoked_reason' => FormResumeLink::REVOKED_REPLACED])->save();
            }
            $token = Str::random(FormResumeLink::TOKEN_LENGTH);
            $link = FormResumeLink::create([
                'form_id' => $form->id,
                'form_submission_id' => $draft->id,
                'token_hash' => FormResumeLink::hashToken($token),
                'email' => $email,
                'position' => $position,
                'owns_draft' => $previous?->owns_draft ?? !$form->collectsPartialResponses(),
                'expires_at' => $expiresAt,
            ]);

            return ['link' => $link, 'token' => $token];
        });

        if ($issued['token'] === null) {
            return ['link' => $issued['link'], 'mailed' => false];
        }

        $this->recordMail($form, $email, $ip);
        Mail::to($email)->queue(new ResumeLinkMail(
            $form,
            $issued['link'],
            self::resumeUrl($form, $issued['token']),
            $locale,
            self::formHasSignature($form),
            self::draftHasFiles($form, $draft),
        ));

        return ['link' => $issued['link'], 'mailed' => true];
    }

    public function find(Form $form, mixed $token): ?FormResumeLink
    {
        if (!is_string($token) || preg_match('/^[A-Za-z0-9]{' . FormResumeLink::TOKEN_LENGTH . '}$/', $token) !== 1) {
            return null;
        }

        return FormResumeLink::query()
            ->where('token_hash', FormResumeLink::hashToken($token))
            ->where('form_id', $form->id)
            ->with('submission')
            ->first();
    }

    /** What opening this link leads to, before anything else about the form. */
    public function statusOf(Form $form, FormResumeLink $link): string
    {
        $draft = $link->submission;
        if ($link->revoked_reason === FormResumeLink::REVOKED_COMPLETED
            || $draft?->status === FormSubmission::STATUS_COMPLETED) {
            return self::STATUS_COMPLETED;
        }
        if ($link->isRevoked()) {
            return $link->revoked_reason === FormResumeLink::REVOKED_REPLACED
                ? self::STATUS_REPLACED
                : self::STATUS_REVOKED;
        }
        if ($link->hasExpired()) {
            return self::STATUS_EXPIRED;
        }
        if ($draft === null || $draft->status !== FormSubmission::STATUS_PARTIAL || !$form->offersSaveForLater()) {
            return self::STATUS_UNAVAILABLE;
        }

        return self::STATUS_OPEN;
    }

    /** "שינוי כתובת", or the respondent no longer wants the link around. */
    public function revokeFor(FormSubmission $draft): int
    {
        return $draft->resumeLinks()->live()->update([
            'revoked_at' => now(),
            'revoked_reason' => FormResumeLink::REVOKED_RESPONDENT,
        ]);
    }

    /**
     * The draft was sent: its links have done their job, and the address
     * they went to is no longer needed.
     */
    public static function closeForSentDraft(int $submissionId): void
    {
        FormResumeLink::query()
            ->where('form_submission_id', $submissionId)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
        FormResumeLink::query()
            ->where('form_submission_id', $submissionId)
            ->update(['revoked_reason' => FormResumeLink::REVOKED_COMPLETED, 'email' => null]);
    }

    /**
     * Drafts that exist only for their link, once no live link is left and
     * nobody touched them for a day; then link rows kept past their expiry
     * only to say "expired". A form that now keeps partial responses anyway
     * keeps its drafts: they are partial responses like any other.
     *
     * @return array{drafts: int, links: int}
     */
    public function purge(): array
    {
        $idleBefore = now()->subDay();
        $drafts = 0;
        FormSubmission::query()
            ->select(['id', 'form_id'])
            ->where('status', FormSubmission::STATUS_PARTIAL)
            ->where('updated_at', '<=', $idleBefore)
            ->whereHas('resumeLinks', fn ($links) => $links->where('owns_draft', true))
            ->whereDoesntHave('resumeLinks', fn ($links) => $links->live())
            ->chunkById(self::PURGE_BATCH, function ($rows) use ($idleBefore, &$drafts): void {
                foreach ($rows->groupBy('form_id') as $formId => $group) {
                    $form = Form::with('workspace')->find($formId);
                    if ($form === null || $form->collectsPartialResponses()) {
                        continue;
                    }
                    try {
                        $drafts += $this->deleter->purgeAbandonedDrafts($form, $group->modelKeys(), $idleBefore);
                    } catch (\Throwable $e) {
                        Log::warning('save_for_later.purge_failed', ['form_id' => $formId, 'error' => $e->getMessage()]);
                    }
                }
            });

        $keepUntil = now()->subDays(max(0, (int) config('formy.save_for_later.keep_expired_days', 30)));
        $links = FormResumeLink::query()
            ->where(fn ($query) => $query->where('expires_at', '<', $keepUntil)->orWhere('revoked_at', '<', $keepUntil))
            ->delete();

        return ['drafts' => $drafts, 'links' => $links];
    }
}
