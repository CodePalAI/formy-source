<?php

namespace App\Console\Commands\Enterprise;

use App\Models\AdminAuditLog;
use App\Models\Enterprise\EnterpriseContact;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Create an enterprise customer and draft its contract from the quote.
 *
 *   php artisan formy:enterprise:create btl "הביטוח הלאומי" \
 *       --legal-name="המוסד לביטוח לאומי" --quote=2026-001 --price=8400 \
 *       --contact-name="…" --contact-email=… --by=staff@formy.co.il
 *
 * The contract is left a draft: record readiness and the PO before activation through
 * "הפעלת החוזה" in /admin/enterprise or `formy:enterprise:activate`. Every
 * term defaults to `config/enterprise.php`, which is the BTL quote; the
 * options change what a different quote says. Running it again for a
 * customer that already has a contract changes nothing.
 */
class EnterpriseCreateCommand extends Command
{
    protected $signature = 'formy:enterprise:create
                            {slug : Short id used in /admin/enterprise/{slug}, lowercase letters, digits and dashes}
                            {name : The customer\'s name as staff and its members see it}
                            {--legal-name= : Legal name for invoices}
                            {--tax-id= : Company or public body number}
                            {--billing-email= : Where invoices go}
                            {--quote= : Quote number}
                            {--price= : Yearly price in shekels before VAT (required)}
                            {--ai-units= : AI requests per contract year}
                            {--messages= : SMS and WhatsApp messages per contract year}
                            {--responses= : Public responses a month above which use is coordinated}
                            {--hours= : Development hours per term}
                            {--support-hours= : Included support hours per term}
                            {--overage= : What AI does once the year\'s requests are used: pause or allow}
                            {--pack-units= : Requests in one overage pack}
                            {--pack-price= : Price of one pack in shekels before VAT}
                            {--hour-rate= : Price of an hour beyond the bank in shekels before VAT}
                            {--features= : Comma-separated: document_studio,sms,whatsapp,activity_log}
                            {--contact-name= : The customer\'s contact person}
                            {--contact-email= : Their email}
                            {--contact-phone= : Their phone}
                            {--contact-role= : Their role at the customer}
                            {--by= : Email of the staff member doing this, for the audit log}';

    protected $description = 'Create an enterprise customer and draft its contract from the quote';

    public function handle(EnterpriseContractLifecycle $lifecycle): int
    {
        $slug = strtolower(trim((string) $this->argument('slug')));
        $name = trim((string) $this->argument('name'));

        $actor = $this->actor();
        if ($actor === false) {
            return self::FAILURE;
        }

        $terms = $this->terms();
        if ($terms === null) {
            return self::FAILURE;
        }

        $customer = EnterpriseCustomer::query()->where('slug', $slug)->first();
        if ($customer !== null) {
            $existing = $customer->contracts()
                ->where('status', '!=', EnterpriseContract::STATUS_CANCELLED)
                ->latest('id')
                ->first();
            if ($existing !== null) {
                $this->info(sprintf(
                    'Customer %s (%s) already has contract #%d (%s, %s). Nothing changed; edit it in /admin/enterprise/%s.',
                    $customer->slug,
                    $customer->name,
                    $existing->id,
                    $existing->quote_number ?? 'no quote number',
                    $existing->phase(),
                    $customer->slug,
                ));

                return self::SUCCESS;
            }
        } else {
            $validator = Validator::make(['slug' => $slug, 'name' => $name], [
                'slug' => ['required', 'string', 'max:64', 'regex:/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/', 'not_in:new'],
                'name' => ['required', 'string', 'max:191'],
            ]);
            if ($validator->fails()) {
                foreach ($validator->errors()->all() as $error) {
                    $this->error($error);
                }

                return self::FAILURE;
            }
        }

        [$customer, $contract] = DB::transaction(function () use ($customer, $slug, $name, $lifecycle, $terms, $actor): array {
            if ($customer === null) {
                $details = array_filter([
                    'slug' => $slug,
                    'name' => $name,
                    'legal_name' => $this->option('legal-name'),
                    'tax_id' => $this->option('tax-id'),
                    'billing_email' => $this->option('billing-email'),
                ], static fn ($value) => $value !== null && $value !== '');
                $customer = EnterpriseCustomer::query()->create($details + ['status' => EnterpriseCustomer::STATUS_PROSPECT]);
                self::audit('enterprise.customer.create', $customer, $actor, "Enterprise customer {$customer->name} created (console)", ['after' => $details]);
            }

            $contract = $lifecycle->draft($customer, $terms);

            if (($contactName = trim((string) $this->option('contact-name'))) !== '') {
                EnterpriseContact::query()->create([
                    'enterprise_customer_id' => $customer->id,
                    'name' => $contactName,
                    'email' => $this->option('contact-email') ?: null,
                    'phone' => $this->option('contact-phone') ?: null,
                    'role_title' => $this->option('contact-role') ?: null,
                    'is_primary' => true,
                    'receives_alerts' => true,
                    'receives_reports' => true,
                    'receives_invoices' => false,
                ]);
            }

            self::audit('enterprise.contract.create', $customer, $actor, "Enterprise contract drafted for {$customer->name} (console)", [
                'contract_id' => $contract->id,
                'after' => $terms,
            ]);

            return [$customer, $contract];
        });

        $this->info(sprintf('Customer %s (%s), contract #%d drafted.', $customer->slug, $customer->name, $contract->id));
        $this->table(['Term', 'Value'], [
            ['Quote', $contract->quote_number ?? '—'],
            ['Price', self::shekels((int) $contract->price_agorot) . ' + VAT = ' . self::shekels($contract->totalAgorot())],
            ['AI requests / year', $contract->quota(EnterpriseContract::METRIC_AI) ?? 'unlimited'],
            ['SMS + WhatsApp / year', $contract->quota(EnterpriseContract::METRIC_MESSAGES) ?? 'unlimited'],
            ['Responses / month (watched)', $contract->quota('responses_per_month') ?? '—'],
            ['Hours bank', $contract->quota('hours') ?? '—'],
            ['Included support hours', $contract->quota('support_hours') ?? '—'],
            ['Payment terms', $contract->payment_terms . ' (EOM30: 30 days after month-end of valid invoice receipt)'],
            ['When AI runs out', $contract->ai_overage_policy],
            ['Pack', $contract->ai_pack_units . ' requests for ' . self::shekels((int) $contract->ai_pack_price_agorot) . ' + VAT'],
            ['Extra hour', self::shekels((int) $contract->hour_rate_agorot) . ' + VAT'],
            ['Features', implode(', ', array_keys(array_filter((array) $contract->features))) ?: '—'],
        ]);
        $this->line(sprintf(
            'Next: link its workspaces (formy:enterprise:link %s …), record commercial readiness in /admin/enterprise, then activate with an authorized --by staff email. No approval is inferred from creating this draft.',
            $customer->slug,
        ));

        return self::SUCCESS;
    }

    /**
     * The quote's terms from the options, over the config defaults the
     * draft starts from. Null when an option is invalid.
     *
     * @return array<string, mixed>|null
     */
    private function terms(): ?array
    {
        $defaults = (array) config('enterprise.defaults', []);
        $terms = [];
        $errors = [];

        if (($quote = trim((string) $this->option('quote'))) !== '') {
            $terms['quote_number'] = $quote;
        }

        $shekels = function (string $option, string $field) use (&$terms, &$errors): void {
            $value = $this->option($option);
            if ($value === null || $value === '') {
                return;
            }
            if (! is_numeric($value) || (float) $value < 0) {
                $errors[] = "--{$option} must be an amount in shekels.";

                return;
            }
            $terms[$field] = (int) round((float) $value * 100);
        };
        $shekels('price', 'price_agorot');
        $shekels('pack-price', 'ai_pack_price_agorot');
        $shekels('hour-rate', 'hour_rate_agorot');
        if (! isset($terms['price_agorot']) && $errors === []) {
            $errors[] = '--price is required: the quote\'s yearly price in shekels before VAT, such as --price=8400.';
        }

        $quotas = (array) ($defaults['quotas'] ?? []);
        foreach (['ai-units' => 'ai_units', 'messages' => 'messages', 'responses' => 'responses_per_month', 'hours' => 'hours', 'support-hours' => 'support_hours'] as $option => $key) {
            $value = $this->option($option);
            if ($value === null || $value === '') {
                continue;
            }
            if (! ctype_digit((string) $value)) {
                $errors[] = "--{$option} must be a whole number.";

                continue;
            }
            $quotas[$key] = (int) $value;
        }
        $terms['quotas'] = $quotas;

        if (($packUnits = $this->option('pack-units')) !== null && $packUnits !== '') {
            ctype_digit((string) $packUnits) && (int) $packUnits > 0
                ? $terms['ai_pack_units'] = (int) $packUnits
                : $errors[] = '--pack-units must be a whole number above 0.';
        }

        if (($overage = $this->option('overage')) !== null && $overage !== '') {
            in_array($overage, [EnterpriseContract::OVERAGE_PAUSE, EnterpriseContract::OVERAGE_ALLOW], true)
                ? $terms['ai_overage_policy'] = $overage
                : $errors[] = '--overage must be pause or allow.';
        }

        if (($features = $this->option('features')) !== null && $features !== '') {
            $named = array_values(array_filter(array_map('trim', explode(',', (string) $features))));
            $unknown = array_diff($named, EnterpriseContract::FEATURES);
            if ($unknown !== []) {
                $errors[] = '--features: unknown ' . implode(', ', $unknown) . '. Known: ' . implode(', ', EnterpriseContract::FEATURES) . '.';
            } else {
                $terms['features'] = array_fill_keys(EnterpriseContract::FEATURES, false);
                foreach ($named as $feature) {
                    $terms['features'][$feature] = true;
                }
            }
        }

        foreach ($errors as $error) {
            $this->error($error);
        }

        return $errors === [] ? $terms : null;
    }

    /** The staff member named by --by; null when none was named, false when it names nobody. */
    private function actor(): User|null|false
    {
        $email = trim((string) $this->option('by'));
        if ($email === '') {
            return null;
        }

        $user = User::query()->whereRaw('LOWER(email) = ?', [mb_strtolower($email)])->first();
        if ($user === null) {
            $this->error("No user with the email {$email} (--by).");

            return false;
        }

        return $user;
    }

    /** @param  array<string, mixed>  $meta */
    private static function audit(string $action, EnterpriseCustomer $customer, ?User $actor, string $summary, array $meta): void
    {
        AuditLogger::record($action, [
            'category' => AdminAuditLog::CATEGORY_ADMIN,
            'actor' => $actor,
            'target' => $customer,
            'summary' => $summary,
            'meta' => ['customer_id' => $customer->id, 'customer_slug' => $customer->slug, 'source' => 'console'] + $meta,
        ]);
    }

    private static function shekels(int $agorot): string
    {
        return '₪' . number_format($agorot / 100, $agorot % 100 === 0 ? 0 : 2);
    }
}
