<?php

namespace App\Http\Controllers\Email;

use App\Http\Controllers\Controller;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Service\Email\EmailConsentService;
use Illuminate\Http\Request;

/**
 * The unsubscribe endpoint, reached from a link in a footer or from a mail
 * client's own one-click control.
 *
 * Unauthenticated by design: the person clicking is holding a signed link in an
 * email client, months after the send, with no session. Requiring a login to
 * stop receiving mail is the pattern the Gmail and Yahoo bulk-sender rules
 * exist to stamp out — and an unsubscribe that fails is a spam complaint, which
 * costs far more than the link being guessable would.
 *
 * The signature covers the address, so one recipient cannot unsubscribe
 * another by editing the URL.
 */
class UnsubscribeController extends Controller
{
    public function __construct(private readonly EmailConsentService $consent)
    {
    }

    /**
     * RFC 8058 one-click, and the landing page's own request.
     *
     * Gmail POSTs here without asking the reader anything, so this must act
     * immediately and must not render a confirmation step; a mail client's
     * request says `List-Unsubscribe=One-Click` and gets the empty 204. The
     * landing page POSTs the same signed address for JSON, so it can offer the
     * way back. (Every API request is answered as JSON, so the Accept header
     * cannot tell the two apart.)
     */
    public function oneClick(Request $request)
    {
        $suppression = $this->apply($request);

        if ($request->input('List-Unsubscribe') === 'One-Click') {
            return response()->noContent();
        }

        return response()->json($this->unsubscribed($suppression));
    }

    /**
     * A GET on the unsubscribe address never unsubscribes.
     *
     * The same signed address is the List-Unsubscribe header, and anti-spam
     * filters fetch header URLs by themselves (RFC 8058 §1): a GET that acted
     * took readers off our mail whenever a scanner looked at the message. A
     * person who opens the address in a browser lands on the page instead,
     * which unsubscribes with a POST and offers the way back. The query is
     * passed on exactly as it arrived, because the signature covers it.
     */
    public function show(Request $request)
    {
        $query = (string) $request->server->get('QUERY_STRING');

        return redirect()->away(front_url('/email/unsubscribe').($query !== '' ? '?'.$query : ''));
    }

    public function resubscribe(Request $request)
    {
        $email = EmailSuppression::normalize((string) $request->query('email'));
        $this->consent->resubscribe($email);

        return response()->json([
            'unsubscribed' => false,
            'email' => $email,
            'message' => __('נרשמת מחדש לרשימת הדיוור.'),
            'preferences_url' => $this->consent->preferencesUrl($email),
        ]);
    }

    /** @return array<string, mixed> */
    private function unsubscribed(EmailSuppression $suppression): array
    {
        return [
            'unsubscribed' => true,
            'email' => $suppression->email,
            'scope' => $suppression->scope,
            'message' => __('הוסרת מרשימת הדיוור. מיילים תפעוליים כמו איפוס סיסמה ימשיכו להישלח.'),
            // Handed back so the landing page can offer the reversal, and the
            // finer-grained settings, without the reader signing in.
            'resubscribe_url' => $this->consent->resubscribeUrl($suppression->email),
            'preferences_url' => $this->consent->preferencesUrl($suppression->email),
        ];
    }

    /**
     * One scope regardless of which category's email was clicked.
     *
     * Somebody unsubscribing from a nudge about an empty form is not asking to
     * keep receiving marketing instead; they are asking to stop hearing from us
     * about things that are not their account. Honouring only the narrow
     * category would technically comply and would get us reported as spam.
     */
    private function apply(Request $request): EmailSuppression
    {
        $email = EmailSuppression::normalize((string) $request->query('email'));

        return $this->consent->suppress(
            email: $email,
            scope: EmailSuppression::SCOPE_OPTIONAL,
            reason: EmailSuppression::REASON_UNSUBSCRIBE,
            source: 'link',
            emailMessageId: $this->lastMessageId($email, $request->query('category')),
        );
    }

    /**
     * Which email prompted this, so the admin screen can answer "what made them
     * leave" rather than only "they left".
     */
    private function lastMessageId(string $email, ?string $category): ?int
    {
        if ($email === '') {
            return null;
        }

        return EmailMessage::query()
            ->forRecipient($email)
            ->when($category, fn ($query) => $query->where('category', $category))
            ->latest('id')
            ->value('id');
    }
}
