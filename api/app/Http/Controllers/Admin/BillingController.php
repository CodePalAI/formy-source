<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use App\Service\Billing\PaddleFailureReporter;
use Illuminate\Support\Facades\Log;
use Laravel\Paddle\Cashier;
use Throwable;

/**
 * Admin/moderator-only billing surface. Paddle Billing v2 equivalents:
 *
 *   getCustomer       — GET /customers/{id}
 *   updateCustomer    — PATCH /customers/{id}
 *   getSubscriptions  — local subscriptions table (kept in sync by webhooks)
 *   getPayments       — local transactions table (kept in sync by webhooks)
 */
class BillingController extends Controller
{
    public function __construct()
    {
        $this->middleware('moderator');
    }

    public function getCustomer(User $user)
    {
        if (!$user->customer) {
            return $this->error([
                "message" => trans("messages.billing.stripe_user_missing"),
            ]);
        }

        // Paddle is a read-through enrichment here, not the source of truth:
        // Cashier keeps the local `customers` row in sync from webhooks. A
        // Paddle key that can't read this customer (wrong environment, deleted
        // customer, revoked permission) or an unreachable API therefore
        // degrades to the local copy instead of 500ing the whole panel.
        $customer = null;

        try {
            $customer = Cashier::api('GET', 'customers/' . $user->customer->paddle_id)->json('data');
        } catch (Throwable $e) {
            PaddleFailureReporter::report($e, 'admin.customer_lookup', [
                'user_id' => $user->id,
                'paddle_customer_id' => $user->customer->paddle_id,
            ]);
            Log::warning('Admin billing: Paddle customer lookup failed, falling back to the local record.', [
                'user_id' => $user->id,
                'paddle_id' => $user->customer->paddle_id,
                'exception' => $e->getMessage(),
            ]);
        }

        return $this->success([
            'billing_email' => $customer['email'] ?? $user->customer->email,
            'billing_name' => $customer['name'] ?? $user->customer->name,
            'paddle_unavailable' => $customer === null,
        ]);
    }
    public function updateCustomer(Request $request)
    {
        $request->validate([
            'user_id' => 'required',
            'billing_email' => 'required|email',
            'billing_name' => 'required|string|max:255',
        ]);

        $user = User::findOrFail($request->get("user_id"));

        if (!$user->customer) {
            return $this->error([
                "message" => trans("messages.billing.stripe_user_missing"),
            ]);
        }

        AdminController::log('Update billing customer', [
            'user_id' => $user->id,
            'paddle_id' => $user->customer->paddle_id,
        ]);

        // Unlike the read path we must not degrade here: writing the local row
        // after Paddle rejected the change would leave the two permanently out
        // of sync and report success for an update that never happened.
        try {
            Cashier::api('PATCH', 'customers/' . $user->customer->paddle_id, [
                'email' => $request->billing_email,
                'name' => $request->billing_name,
            ]);
        } catch (Throwable $e) {
            PaddleFailureReporter::report($e, 'admin.update_customer', [
                'user_id' => $user->id,
                'paddle_customer_id' => $user->customer->paddle_id,
            ]);

            return $this->error([
                'message' => trans('messages.billing.paddle_update_failed'),
            ]);
        }

        $user->customer->update([
            'email' => $request->billing_email,
            'name' => $request->billing_name,
        ]);

        return $this->success(['message' => trans('messages.billing.updated')]);
    }

    public function getSubscriptions(User $user)
    {
        if (!$user->customer) {
            return $this->error([
                "message" => trans("messages.billing.stripe_user_missing"),
            ]);
        }

        $subscriptions = $user->subscriptions()->latest()->take(100)->get()->map(function ($subscription) use ($user) {
            return [
                "id" => $subscription->id,
                "paddle_id" => $subscription->paddle_id,
                "name" => ucfirst($user->name),
                "plan" => $subscription->type,
                "status" => $subscription->status,
                "creation_date" => $subscription->created_at->format('Y-m-d'),
                "canceled_at" => $subscription->ends_at ? $subscription->ends_at->format('Y-m-d') : null,
            ];
        });

        return $this->success([
            'subscriptions' => $subscriptions,
        ]);
    }

    public function getPayments(User $user)
    {
        if (!$user->customer) {
            return $this->error([
                "message" => trans("messages.billing.stripe_user_missing"),
            ]);
        }

        // Paddle persists each transaction.* webhook into the local
        // `transactions` table via Cashier-Paddle; that's our source of
        // truth (no per-payment Paddle API call needed).
        $payments = $user->transactions()->latest('billed_at')->take(100)->get()->map(function ($transaction) use ($user) {
            return [
                "id" => $transaction->paddle_id,
                "invoice_number" => $transaction->invoice_number,
                "amount_paid" => $transaction->total,
                "currency" => $transaction->currency,
                "name" => ucfirst($user->name),
                "creation_date" => $transaction->billed_at?->toISOString(),
                "status" => $transaction->status,
            ];
        });

        return $this->success([
            'payments' => $payments,
        ]);
    }
}
