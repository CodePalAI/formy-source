<?php

namespace App\Http\Controllers\Email;

use App\Http\Controllers\Controller;
use App\Http\Middleware\AcceptsJsonMiddleware;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailPreference;
use App\Models\Email\EmailSuppression;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * Somebody's own notification settings.
 *
 * This endpoint exists because of a link that did not. Sixteen shipped
 * templates render a "manage your preferences" footer link pointing at
 * `/settings/notifications`, and no such route had ever been written — on
 * either side. The quietest way we offered people to ask for less mail was a
 * 404, which leaves them exactly two options: ignore us, or report us.
 *
 * Reachable without a session, for the same reason the unsubscribe endpoint is:
 * the reader is in a mail client months after the send. A preferences page that
 * opens a login form is a preferences page nobody completes, and the fallback
 * they reach for instead is the spam button — which costs the sending domain
 * that password resets also depend on.
 *
 * The signature covers the address, so one recipient cannot read or change
 * another's settings by editing the URL.
 */
class EmailPreferencesController extends Controller
{
    /**
     * The topics somebody may actually decide about, in the words they would
     * use.
     *
     * Deliberately not the internal category names. `lifecycle` and `marketing`
     * are routing vocabulary: they describe which budget an email spends and
     * which legal footer it carries, and they mean nothing to the person
     * reading. Somebody deciding what they want from us is answering "do I want
     * tips while I am learning this" and "do I want to hear about new things" —
     * so those are the questions asked.
     */
    private const TOPICS = [
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::CATEGORY_MARKETING,
    ];

    public function __construct(private readonly EmailConsentService $consent)
    {
    }

    /**
     * Read the current settings.
     *
     * Answers for an address rather than an account, because an address is all
     * a signed link can prove. A recipient with no user row still gets a truthful
     * answer about what we will and will not send them.
     */
    public function show(Request $request)
    {
        $email = $this->email($request);

        // A browser following a footer link wants the page; the page itself
        // wants the data. Same URL for both, because the signature is computed
        // over the URL — mint a second one for the page to call and the reader
        // is carrying two links, or the page cannot save what it just showed.
        if ($request->route()?->getName() === 'email.preferences' && $this->wantsHtml($request)) {
            return redirect()->away(
                rtrim((string) config('app.front_url', config('app.url')), '/')
                .'/settings/notifications?'
                .$request->getQueryString()
            );
        }

        $user = $this->user($email);

        return response()->json($this->state($email, $user));
    }

    /**
     * Change one topic, stop everything optional at once, or resume.
     *
     * All three in one endpoint because they are one decision from the reader's
     * side — "less of this", "none of this", "that again" — and splitting them
     * across requests would let a page show a half-applied state if the second
     * failed.
     */
    public function update(Request $request)
    {
        $data = $request->validate([
            'topic' => ['nullable', 'string', 'in:'.implode(',', self::TOPICS)],
            'subscribed' => ['required_with:topic', 'boolean'],
            'stop_all' => ['nullable', 'boolean'],
        ]);

        $email = $this->email($request);
        $user = $this->user($email);

        if (array_key_exists('stop_all', $data) && $data['stop_all'] !== null) {
            if ($data['stop_all']) {
                $this->consent->suppress(
                    email: $email,
                    scope: EmailSuppression::SCOPE_OPTIONAL,
                    reason: EmailSuppression::REASON_UNSUBSCRIBE,
                    source: 'preferences',
                );
            } else {
                // The mirror of the branch above, and it has to exist even
                // though a per-topic write would also lift the suppression:
                // an address with no account behind it can still have stopped
                // everything, and a per-topic write is exactly what this
                // endpoint refuses for them. Without this they could switch us
                // off and never switch us back on.
                //
                // Only the blanket row goes. Whatever per-topic choices they
                // had are still on the account, so resuming restores those
                // rather than opting them into everything.
                $this->consent->resubscribe($email);
            }

            return response()->json($this->state($email, $this->user($email)));
        }

        if (array_key_exists('topic', $data) && $data['topic'] !== null) {
            if ($user === null) {
                // No account behind this address, so there is nowhere to record
                // a per-topic choice. Rather than silently succeeding and
                // showing a toggle that will reset on reload, the honest answer
                // is the one blunt control that does work for an address.
                return response()->json([
                    'message' => __('כדי לבחור נושאים בנפרד יש להתחבר לחשבון. אפשר לעצור את כל הדיוור מכאן.'),
                ], 422);
            }

            $subscribed = (bool) $data['subscribed'];

            $this->consent->setPreference($user, $data['topic'], $subscribed, 'preferences');

            // Turning a topic back on has to lift the blanket suppression too,
            // or the page would report "on" while the consent gate silently
            // kept blocking. A control that lies about its own effect is worse
            // than no control.
            if ($subscribed) {
                $this->consent->resubscribe($email);
            }
        }

        return response()->json($this->state($email, $this->user($email)));
    }

    /**
     * Everything the page needs to render honestly, including *why* something
     * cannot be changed.
     */
    private function state(string $email, ?User $user): array
    {
        $suppressions = EmailSuppression::query()
            ->active()
            ->where('email', $email)
            ->get();

        // Split by what this page can actually undo. `resubscribe()` removes
        // unsubscribe rows and nothing else, so anything else is a block the
        // reader cannot lift from here.
        $stoppedAll = $suppressions->contains(
            fn (EmailSuppression $row) => $row->reason === EmailSuppression::REASON_UNSUBSCRIBE
                && in_array($row->scope, [EmailSuppression::SCOPE_OPTIONAL, EmailSuppression::SCOPE_ALL], true)
        );

        // A bounce, a complaint, or a row an operator added. Reported because
        // without it the page would show two cheerful switches to somebody we
        // are not delivering to at all — and offer a Resume button that removes
        // nothing. A control that cannot do what it says is worse than a
        // sentence explaining why.
        $blocked = $suppressions->contains(
            fn (EmailSuppression $row) => $row->reason !== EmailSuppression::REASON_UNSUBSCRIBE
        );

        $preferences = $user === null
            ? collect()
            : EmailPreference::query()->where('user_id', $user->id)->get()->keyBy('topic');

        return [
            'email' => $email,
            'identified' => $user !== null,
            'stopped_all' => $stoppedAll,
            'blocked' => $blocked,
            'topics' => collect(self::TOPICS)->map(fn (string $topic) => [
                'key' => $topic,
                // No row means no decision, and no decision means subscribed.
                'subscribed' => ! $stoppedAll
                    && (bool) ($preferences[$topic]->subscribed ?? true),
            ])->values()->all(),
        ];
    }

    /**
     * Whose settings these are.
     *
     * A signed link names the address; a session names the account. Both are
     * accepted so the same page serves a reader arriving from a footer and one
     * who navigated there from inside the product.
     *
     * The query is read *only* on the signed route, and that restriction is the
     * whole security of this endpoint. The session route is deliberately not
     * signed, so if it trusted `?email=` too, any logged-in person could read
     * and rewrite anybody else's settings by typing their address into the URL.
     */
    private function email(Request $request): string
    {
        if ($this->isSignedRoute($request)) {
            $signed = EmailSuppression::normalize((string) $request->query('email', ''));

            if ($signed !== '') {
                return $signed;
            }
        }

        $user = Auth::user();

        abort_unless($user instanceof User, 403);

        return EmailSuppression::normalize((string) $user->email);
    }

    /**
     * Whether this request arrived through the signed, sessionless route.
     *
     * Decided from the route name rather than from `hasValidSignature()`: the
     * signed group already rejects a bad signature before the controller runs,
     * and asking again here would make the session route start trusting a
     * query parameter the moment somebody forwarded a valid link into it.
     */
    private function isSignedRoute(Request $request): bool
    {
        return str_starts_with((string) $request->route()?->getName(), 'email.preferences');
    }

    /**
     * Whether a browser, rather than the page's own fetch, is asking.
     *
     * `AcceptsJsonMiddleware` rewrites `Accept` to `application/json` on every
     * API request, so the usual negotiation helpers cannot answer this. It
     * stashes what the client originally asked for precisely so routes a
     * browser navigates to directly — signed downloads, and now this — can
     * still tell the difference.
     */
    private function wantsHtml(Request $request): bool
    {
        if ($request->ajax()) {
            return false;
        }

        $accept = $request->attributes->get(AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE);

        return is_string($accept) && str_contains(strtolower($accept), 'text/html');
    }

    private function user(string $email): ?User
    {
        return User::query()->whereRaw('LOWER(email) = ?', [$email])->first();
    }
}
