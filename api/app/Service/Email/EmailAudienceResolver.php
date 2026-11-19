<?php

namespace App\Service\Email;

use App\Models\User;
use App\Service\Billing\BillingSource;
use App\Service\BillingHelper;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Validation\ValidationException;

/**
 * Turns an audience filter into a set of people.
 *
 * The rule that shapes everything here: **a filter is data, never a query.**
 * Admin-authored JSON selects from a fixed catalogue of named filters, each of
 * which applies its own constrained clause. Nothing an author writes reaches
 * the database as SQL, a column name, or a relation name.
 *
 * The second rule: **unknown filters resolve to nobody.** Every other part of
 * this system fails closed by not sending; an audience that failed open would
 * mail the entire user table. So a filter key that is not in the catalogue is
 * an error at validation time and an empty audience at resolve time — the two
 * safe answers, in that order of preference.
 */
class EmailAudienceResolver
{
    public const ENTITY_USER = 'user';

    /**
     * Statuses that mean somebody is paying, or is expected to resume paying.
     *
     * Past-due is included deliberately: a customer whose card just failed has
     * not left, and treating them as free would put them in the "upgrade now"
     * campaign on the worst possible day.
     */
    private const PAYING_STATUSES = ['active', 'trialing', 'past_due'];

    /**
     * Every filter that may appear in an audience.
     *
     * The array is the contract: the admin UI renders from it, the validator
     * checks against it, and the resolver dispatches on it. Adding an audience
     * dimension means adding one entry and one method, and it becomes
     * available in all three places at once.
     *
     * @return array<string, array{label: string, type: string, options?: array, unit?: string}>
     */
    public function catalog(): array
    {
        return [
            'plan' => [
                'label' => 'Subscription plan',
                'type' => 'select_multiple',
                'options' => $this->planOptions(),
            ],
            'subscription_status' => [
                'label' => 'Subscription status',
                'type' => 'select_multiple',
                'options' => ['active', 'trialing', 'past_due', 'paused', 'canceled', 'none'],
            ],
            // Where the current plan comes from: paid, a trial of either kind,
            // a staff grant or a licence. The backoffice's own definition, so
            // "paying" here is the "Paying" an operator sees on /admin/users.
            'billing_source' => [
                'label' => 'Plan source',
                'type' => 'select_multiple',
                'options' => BillingSource::userSources(),
            ],
            'registered_days_ago' => [
                'label' => 'Registered',
                'type' => 'range',
                'unit' => 'days',
            ],
            'last_seen_days_ago' => [
                'label' => 'Last active',
                'type' => 'range',
                'unit' => 'days',
            ],
            'forms_count' => [
                'label' => 'Number of forms',
                'type' => 'range',
            ],
            'has_published_form' => [
                'label' => 'Has a published form',
                'type' => 'boolean',
            ],
            'has_submissions' => [
                'label' => 'Has received a submission',
                'type' => 'boolean',
            ],
            'email_verified' => [
                'label' => 'Email verified',
                'type' => 'boolean',
            ],
            'is_admin' => [
                'label' => 'Is a Formy admin',
                'type' => 'boolean',
            ],
            'user_ids' => [
                'label' => 'Specific users',
                'type' => 'ids',
            ],
        ];
    }

    /**
     * @param  array  $filter  `{"all": [{"key": …, "value": …}, …]}`
     */
    public function resolve(array $filter, string $entity = self::ENTITY_USER): Builder
    {
        return $this->matching($filter, $entity)
            ->whereNull('users.blocked_at')
            ->whereNotNull('users.email');
    }

    public function matching(array $filter, string $entity = self::ENTITY_USER): Builder
    {
        if ($entity !== self::ENTITY_USER || $this->validationErrors($filter) !== []) {
            return User::query()->whereRaw('1 = 0');
        }

        $query = User::query();

        foreach ($this->clauses($filter) as $clause) {
            $this->apply($query, $clause['key'], $clause['value']);
        }

        return $query;
    }

    /**
     * Audiences worth starting from, as ordinary filter data.
     *
     * A preset is a starting point, not a mode: it is written in the same
     * catalogue an author could have typed by hand, so opening one and then
     * editing a bound stays inside the validated language rather than escaping
     * into a special case.
     *
     * `featured` marks the short list the emails rail shows directly. The rest
     * are one search away in the campaign editor's audience picker — the list
     * is meant to be long, and the rail is not.
     *
     * @return array<int, array{key: string, label: string, description: string, featured?: bool, filter: array}>
     */
    public function presets(): array
    {
        return [
            // Signed up, but not yet arrived.
            ['key' => 'no_forms', 'label' => 'No authored forms', 'description' => 'No existing forms created by this account.', 'featured' => true,
                'filter' => ['all' => [['key' => 'forms_count', 'value' => ['max' => 0]]]]],
            ['key' => 'new_users_7d', 'label' => 'Registered in the last 7 days', 'description' => 'Accounts registered within the last seven days.', 'featured' => true,
                'filter' => ['all' => [['key' => 'registered_days_ago', 'value' => ['max' => 7]]]]],
            ['key' => 'new_users_24h', 'label' => 'Registered in the last 24 hours', 'description' => 'Accounts registered within the last day.',
                'filter' => ['all' => [['key' => 'registered_days_ago', 'value' => ['max' => 1]]]]],
            ['key' => 'unverified_email', 'label' => 'Email not verified', 'description' => 'Never confirmed their email address.', 'featured' => true,
                'filter' => ['all' => [['key' => 'email_verified', 'value' => false]]]],
            ['key' => 'stalled_signups', 'label' => 'Signed up, never built', 'description' => 'Registered at least three days ago and still has no existing forms.',
                'filter' => ['all' => [
                    ['key' => 'registered_days_ago', 'value' => ['min' => 3]],
                    ['key' => 'forms_count', 'value' => ['max' => 0]],
                ]]],
            ['key' => 'onboarding_second_week', 'label' => 'Registered 7 to 30 days ago', 'description' => 'Past the first week, not yet a month old.',
                'filter' => ['all' => [['key' => 'registered_days_ago', 'value' => ['min' => 7, 'max' => 30]]]]],

            // Building, but something is missing.
            ['key' => 'forms_without_submissions', 'label' => 'Forms without submissions', 'description' => 'Has an existing authored form, but no submissions, including partial ones.', 'featured' => true,
                'filter' => ['all' => [
                    ['key' => 'forms_count', 'value' => ['min' => 1]],
                    ['key' => 'has_submissions', 'value' => false],
                ]]],
            ['key' => 'unpublished_forms', 'label' => 'No public forms', 'description' => 'Has an existing authored form, but none with public visibility.', 'featured' => true,
                'filter' => ['all' => [
                    ['key' => 'forms_count', 'value' => ['min' => 1]],
                    ['key' => 'has_published_form', 'value' => false],
                ]]],
            ['key' => 'live_and_collecting', 'label' => 'Public form with submissions', 'description' => 'Has a public form and has received at least one submission.',
                'filter' => ['all' => [
                    ['key' => 'has_published_form', 'value' => true],
                    ['key' => 'has_submissions', 'value' => true],
                ]]],
            ['key' => 'power_users', 'label' => 'Five or more forms with submissions', 'description' => 'Heavy authors: at least five existing forms, with submissions on at least one.',
                'filter' => ['all' => [
                    ['key' => 'forms_count', 'value' => ['min' => 5]],
                    ['key' => 'has_submissions', 'value' => true],
                ]]],

            // Where attention is going.
            ['key' => 'active_last_7d', 'label' => 'Active in the last 7 days', 'description' => 'Seen within the last week. Never-active accounts are excluded.',
                'filter' => ['all' => [['key' => 'last_seen_days_ago', 'value' => ['max' => 7]]]]],
            ['key' => 'slipping_away', 'label' => 'Authors going quiet', 'description' => 'Has an existing form, but has not been seen for 14 to 60 days.',
                'filter' => ['all' => [
                    ['key' => 'forms_count', 'value' => ['min' => 1]],
                    ['key' => 'last_seen_days_ago', 'value' => ['min' => 14, 'max' => 60]],
                ]]],
            ['key' => 'inactive_30d', 'label' => 'Inactive for 30 days', 'description' => 'Accounts at least 30 days old, last active at least 30 days ago or never active.', 'featured' => true,
                'filter' => ['all' => [
                    ['key' => 'registered_days_ago', 'value' => ['min' => 30]],
                    ['key' => 'last_seen_days_ago', 'value' => ['min' => 30]],
                ]]],
            ['key' => 'dormant_90d', 'label' => 'Inactive for 90 days', 'description' => 'Accounts at least 90 days old, last active at least 90 days ago or never active.',
                'filter' => ['all' => [
                    ['key' => 'registered_days_ago', 'value' => ['min' => 90]],
                    ['key' => 'last_seen_days_ago', 'value' => ['min' => 90]],
                ]]],

            // Billing. Status presets match a subscription in that state, so an
            // account that resubscribed after canceling matches both.
            ['key' => 'free_plan', 'label' => 'On the free plan', 'description' => 'No active, trialing, or past-due subscription.',
                'filter' => ['all' => [['key' => 'plan', 'value' => ['free']]]]],
            ['key' => 'upgrade_candidates', 'label' => 'Free accounts with traction', 'description' => 'On the free plan, with an existing form that has received submissions.',
                'filter' => ['all' => [
                    ['key' => 'plan', 'value' => ['free']],
                    ['key' => 'forms_count', 'value' => ['min' => 1]],
                    ['key' => 'has_submissions', 'value' => true],
                ]]],
            ['key' => 'trialing', 'label' => 'On a trial', 'description' => 'On a trial now: a Paddle trial with a card on file, or the no-card trial a signature form starts.',
                'filter' => ['all' => [['key' => 'billing_source', 'value' => [BillingSource::PADDLE_TRIAL, BillingSource::APP_TRIAL]]]]],
            ['key' => 'paying_customers', 'label' => 'Paying customers', 'description' => 'Has an active Paddle subscription. Trials and staff grants are not included.',
                'filter' => ['all' => [['key' => 'billing_source', 'value' => [BillingSource::PAID]]]]],
            ['key' => 'past_due', 'label' => 'Payment past due', 'description' => 'Has a subscription whose payment failed and that has not been canceled.',
                'filter' => ['all' => [['key' => 'subscription_status', 'value' => ['past_due']]]]],
            ['key' => 'paused_subscription', 'label' => 'Paused subscription', 'description' => 'Has a paused subscription.',
                'filter' => ['all' => [['key' => 'subscription_status', 'value' => ['paused']]]]],
            ['key' => 'canceled_subscription', 'label' => 'Canceled subscription', 'description' => 'Has a canceled subscription, including accounts that later resubscribed.',
                'filter' => ['all' => [['key' => 'subscription_status', 'value' => ['canceled']]]]],

            // Ourselves, for rehearsing a campaign before it goes anywhere.
            ['key' => 'admins', 'label' => 'Formy admins', 'description' => 'Accounts on the configured admin list.',
                'filter' => ['all' => [['key' => 'is_admin', 'value' => true]]]],
        ];
    }

    public function validate(array $filter, string $attribute = 'filter'): void
    {
        if ($errors = $this->validationErrors($filter)) {
            throw ValidationException::withMessages([$attribute => $errors]);
        }
    }

    /**
     * Validate the entire filter before applying any part of it. Dropping an
     * invalid clause or bound would broaden an otherwise restricted audience.
     *
     * @return array<int, string>
     */
    public function validationErrors(array $filter): array
    {
        if (array_keys($filter) !== ['all']
            || ! is_array($filter['all'])
            || ! array_is_list($filter['all'])) {
            return [__('An audience filter must contain an "all" list of clauses.')];
        }

        $errors = [];
        $catalog = $this->catalog();

        if ($unknown = $this->unknownKeys($filter)) {
            $errors[] = __('Unknown audience filters: :filters', ['filters' => implode(', ', $unknown)]);
        }

        foreach ($filter['all'] as $index => $clause) {
            if (! is_array($clause)
                || ! array_key_exists('key', $clause)
                || ! array_key_exists('value', $clause)
                || array_diff(array_keys($clause), ['key', 'value']) !== []) {
                $errors[] = __('Audience clause :clause must contain only "key" and "value".', ['clause' => $index + 1]);

                continue;
            }

            $key = $clause['key'];

            if (! is_string($key) || ! isset($catalog[$key])) {
                continue;
            }

            $spec = $catalog[$key];
            $value = $clause['value'];
            $valid = match ($spec['type']) {
                'select_multiple' => is_array($value)
                    && array_is_list($value)
                    && $value !== []
                    && collect($value)->every(fn ($item) => is_string($item) && in_array($item, $spec['options'], true)),
                'range' => $this->validRange($value),
                'boolean' => (is_bool($value) || is_int($value) || (is_string($value) && trim($value) !== ''))
                    && $this->boolOrNull($value) !== null,
                'ids' => is_array($value)
                    && array_is_list($value)
                    && collect($value)->every(fn ($id) => $this->validInteger($id, 1)),
                default => false,
            };

            if (! $valid) {
                $expected = match ($spec['type']) {
                    'select_multiple' => __('Use a non-empty list of these values: :values.', ['values' => implode(', ', $spec['options'])]),
                    'range' => __('Use min and/or max non-negative integers, with min no greater than max.'),
                    'boolean' => __('Use a boolean value.'),
                    'ids' => __('Use a list of positive integer user IDs.'),
                    default => __('Unsupported filter type.'),
                };
                $errors[] = __('Invalid value for audience filter ":key" in clause :clause. :expected', [
                    'key' => $key,
                    'clause' => $index + 1,
                    'expected' => $expected,
                ]);
            }
        }

        return $errors;
    }

    /**
     * Which of these filter keys are not real.
     *
     * Returned rather than thrown so the caller can name all of them at once
     * in a 422 instead of making an author fix them one at a time.
     *
     * @return array<int, string>
     */
    public function unknownKeys(array $filter): array
    {
        $catalog = $this->catalog();
        $unknown = [];

        foreach ($this->clauses($filter) as $clause) {
            $key = is_array($clause) ? ($clause['key'] ?? null) : null;

            if (! is_string($key) || ! array_key_exists($key, $catalog)) {
                $unknown[] = is_string($key) ? $key : __('(missing key)');
            }
        }

        return array_values(array_unique($unknown));
    }

    public function count(array $filter, string $entity = self::ENTITY_USER): int
    {
        return $this->resolve($filter, $entity)->count();
    }

    /**
     * Who is in, always in the same order.
     *
     * Ordered by id so that a materialisation interrupted halfway and retried
     * covers the same people in the same sequence.
     */
    public function sample(array $filter, int $limit = 25, string $entity = self::ENTITY_USER): array
    {
        return $this->resolve($filter, $entity)
            ->orderBy('users.id')
            ->limit($limit)
            ->get(['users.id', 'users.name', 'users.email'])
            ->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
            ])
            ->all();
    }

    /**
     * @return array<int, mixed>
     */
    private function clauses(array $filter): array
    {
        $clauses = $filter['all'] ?? [];

        return is_array($clauses) ? $clauses : [];
    }

    private function apply(Builder $query, string $key, mixed $value): void
    {
        match ($key) {
            'plan' => $this->applyPlan($query, $value),
            'subscription_status' => $this->applySubscriptionStatus($query, $value),
            'billing_source' => $this->applyBillingSource($query, $value),
            'registered_days_ago' => $this->applyDateRange($query, 'users.created_at', $value),
            'last_seen_days_ago' => $this->applyDateRange($query, 'users.last_seen_at', $value),
            'forms_count' => $this->applyFormsCount($query, $value),
            'has_published_form' => $this->applyHasPublishedForm($query, $value),
            'has_submissions' => $this->applyHasSubmissions($query, $value),
            'email_verified' => $this->applyBooleanColumn($query, 'users.email_verified_at', $value),
            'is_admin' => $this->applyIsAdmin($query, $value),
            'user_ids' => $this->applyUserIds($query, $value),
            default => null,
        };
    }

    /**
     * Filter by plan tier.
     *
     * A user's tier is a computed, cached attribute rather than a column, so
     * it cannot be filtered on directly. It resolves from the product ids on
     * the subscription's line items — including the synthetic ids that admin
     * grants write — so this maps the requested tiers back to those ids and
     * filters on them. That keeps one definition of what "pro" means instead
     * of a second one that drifts.
     */
    private function applyPlan(Builder $query, mixed $value): void
    {
        $plans = $this->stringList($value);

        if ($plans === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        $wantsFree = in_array('free', $plans, true);
        $productIds = $this->productIdsForTiers(array_diff($plans, ['free']));

        if (! $wantsFree && $productIds === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        $query->where(function (Builder $outer) use ($productIds, $wantsFree) {
            if ($productIds !== []) {
                $outer->orWhereHas('subscriptions', function (Builder $sub) use ($productIds) {
                    $sub->whereIn('status', self::PAYING_STATUSES)
                        ->whereHas('items', fn (Builder $item) => $item->whereIn('product_id', $productIds));
                });
            }

            if ($wantsFree) {
                // Free is the absence of a paying subscription, not a plan
                // anyone is on. Past-due counts as paid: they have not left,
                // and mailing them the "upgrade" campaign would be absurd.
                $outer->orWhereDoesntHave('subscriptions', function (Builder $sub) {
                    $sub->whereIn('status', self::PAYING_STATUSES);
                });
            }
        });
    }

    /**
     * Every product id that resolves to one of these tiers.
     *
     * @param  iterable<string>  $tiers
     * @return array<int, string>
     */
    private function productIdsForTiers(iterable $tiers): array
    {
        $wanted = array_values(array_unique([...$tiers]));

        if ($wanted === []) {
            return [];
        }

        $candidates = array_merge(
            array_map(
                fn (string $family) => BillingHelper::getProductId($family),
                BillingHelper::planFamilies(),
            ),
            BillingHelper::manualProductIds(),
        );

        $ids = [];

        foreach ($candidates as $productId) {
            if (! is_string($productId) || $productId === '') {
                continue;
            }

            if (in_array(BillingHelper::tierForProductId($productId), $wanted, true)) {
                $ids[] = $productId;
            }
        }

        // No configured product for the requested tier means nobody is on it —
        // which must select nobody, not everybody.
        return array_values(array_unique($ids));
    }

    private function applySubscriptionStatus(Builder $query, mixed $value): void
    {
        $statuses = $this->stringList($value);

        if ($statuses === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        $wantsNone = in_array('none', $statuses, true);
        $real = array_values(array_diff($statuses, ['none']));

        $query->where(function (Builder $outer) use ($real, $wantsNone) {
            if ($real !== []) {
                $outer->orWhereHas('subscriptions', fn (Builder $sub) => $sub->whereIn('status', $real));
            }

            if ($wantsNone) {
                $outer->orWhereDoesntHave('subscriptions');
            }
        });
    }

    /**
     * Accounts whose current plan comes from any of these sources. Each
     * account has exactly one, so the sources are an OR over disjoint sets.
     */
    private function applyBillingSource(Builder $query, mixed $value): void
    {
        $sources = array_values(array_intersect($this->stringList($value), BillingSource::userSources()));

        if ($sources === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        $query->where(function (Builder $outer) use ($sources) {
            foreach ($sources as $source) {
                $outer->orWhere(fn (Builder $users) => BillingSource::constrainUsers($users, $source));
            }
        });
    }

    /**
     * "Between 7 and 30 days ago" over a timestamp column.
     *
     * The mapping is deliberately inverted: a larger "days ago" is an earlier
     * date. `min` is the closest to now, which is what an author means by "at
     * least 7 days ago".
     */
    private function applyDateRange(Builder $query, string $column, mixed $value): void
    {
        if (! is_array($value)) {
            return;
        }

        $min = $this->intOrNull($value['min'] ?? null);
        $max = $this->intOrNull($value['max'] ?? null);

        if ($min === null && $max === null) {
            return;
        }

        // A null in an activity column means "never", which is further in the
        // past than any date. Excluding those rows from an "inactive for 30
        // days" audience would drop exactly the people it is about.
        $treatNullAsAncient = $max === null;

        $query->where(function (Builder $outer) use ($column, $min, $max, $treatNullAsAncient) {
            $outer->where(function (Builder $inner) use ($column, $min, $max) {
                if ($min !== null) {
                    $inner->where($column, '<=', Carbon::now()->subDays($min));
                }

                if ($max !== null) {
                    $inner->where($column, '>=', Carbon::now()->subDays($max));
                }
            });

            if ($treatNullAsAncient) {
                $outer->orWhereNull($column);
            }
        });
    }

    private function applyFormsCount(Builder $query, mixed $value): void
    {
        if (! is_array($value)) {
            return;
        }

        $min = $this->intOrNull($value['min'] ?? null);
        $max = $this->intOrNull($value['max'] ?? null);
        // Counted as the admin user list counts them: untouched drafts the
        // editor kept by itself are not forms anybody built.
        $authored = fn ($forms) => $forms->authored();

        if ($min !== null) {
            $query->has('forms', '>=', $min, 'and', $authored);
        }

        if ($max !== null) {
            // `has(…, '<=', 0)` is not expressible, so zero becomes its own
            // clause rather than silently matching everybody.
            $max === 0
                ? $query->doesntHave('forms', 'and', $authored)
                : $query->has('forms', '<=', $max, 'and', $authored);
        }
    }

    private function applyHasPublishedForm(Builder $query, mixed $value): void
    {
        $wants = $this->boolOrNull($value);

        if ($wants === null) {
            return;
        }

        $published = fn (Builder $form) => $form->where('visibility', 'public');

        $wants
            ? $query->whereHas('forms', $published)
            : $query->whereDoesntHave('forms', $published);
    }

    private function applyHasSubmissions(Builder $query, mixed $value): void
    {
        $wants = $this->boolOrNull($value);

        if ($wants === null) {
            return;
        }

        $withSubmissions = fn (Builder $form) => $form->has('submissions');

        $wants
            ? $query->whereHas('forms', $withSubmissions)
            : $query->whereDoesntHave('forms', $withSubmissions);
    }

    private function applyBooleanColumn(Builder $query, string $column, mixed $value): void
    {
        $wants = $this->boolOrNull($value);

        if ($wants === null) {
            return;
        }

        $wants ? $query->whereNotNull($column) : $query->whereNull($column);
    }

    private function applyIsAdmin(Builder $query, mixed $value): void
    {
        $wants = $this->boolOrNull($value);

        if ($wants === null) {
            return;
        }

        $admins = array_values(array_filter(
            (array) config('opnform.admin_emails', []),
            'is_string',
        ));

        if ($admins === []) {
            // No admins configured: "is an admin" matches nobody, "is not"
            // matches everybody. Both are the literal truth.
            $wants ? $query->whereRaw('1 = 0') : null;

            return;
        }

        $wants
            ? $query->whereIn('users.email', $admins)
            : $query->whereNotIn('users.email', $admins);
    }

    private function applyUserIds(Builder $query, mixed $value): void
    {
        $ids = array_values(array_filter(
            array_map(fn ($id) => is_numeric($id) ? (int) $id : null, (array) $value),
        ));

        // An explicit-id audience with no valid ids is empty, not universal.
        $query->whereIn('users.id', $ids === [] ? [0] : $ids);
    }

    /**
     * @return array<int, string>
     */
    private function stringList(mixed $value): array
    {
        return array_values(array_filter((array) $value, 'is_string'));
    }

    private function intOrNull(mixed $value): ?int
    {
        return is_numeric($value) ? (int) $value : null;
    }

    private function validInteger(mixed $value, int $minimum = 0): bool
    {
        return (is_int($value) || is_string($value))
            && filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => $minimum]]) !== false;
    }

    private function validRange(mixed $value): bool
    {
        if (! is_array($value) || array_diff(array_keys($value), ['min', 'max']) !== []) {
            return false;
        }

        $min = $value['min'] ?? null;
        $max = $value['max'] ?? null;

        return ($min !== null || $max !== null)
            && ($min === null || $this->validInteger($min))
            && ($max === null || $this->validInteger($max))
            && ($min === null || $max === null || (int) $min <= (int) $max);
    }

    private function boolOrNull(mixed $value): ?bool
    {
        return is_bool($value) ? $value : filter_var($value, FILTER_VALIDATE_BOOL, FILTER_NULL_ON_FAILURE);
    }

    /**
     * @return array<int, string>
     */
    private function planOptions(): array
    {
        return array_values(array_unique(array_merge(
            ['free'],
            BillingHelper::grantableTiers(),
            array_filter(
                array_map(
                    fn (string $family) => BillingHelper::tierForProductId(BillingHelper::getProductId($family)),
                    BillingHelper::planFamilies(),
                ),
                'is_string',
            ),
        )));
    }
}
