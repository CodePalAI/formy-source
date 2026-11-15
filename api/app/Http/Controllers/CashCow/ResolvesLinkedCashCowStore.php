<?php

namespace App\Http\Controllers\CashCow;

use App\Models\CashCow\CashCowStore;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;

/**
 * For settings-page endpoints that only make sense once the store is linked:
 * they all act on the linked workspace and nothing else.
 */
trait ResolvesLinkedCashCowStore
{
    protected function linkedStore(Request $request): CashCowStore
    {
        /** @var CashCowStore $store */
        $store = $request->attributes->get('cashcow_store');

        if (! $store->isLinked() || $store->workspace === null) {
            throw new HttpResponseException(response()->json([
                'message' => trans('messages.cashcow.errors.not_linked'),
                'code' => 'cashcow.not_linked',
            ], 409));
        }

        return $store;
    }
}
