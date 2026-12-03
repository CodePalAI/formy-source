<?php

namespace Tests\Helpers;

use GuzzleHttp\Promise\PromiseInterface;
use Illuminate\Support\Facades\Http;

/**
 * Cardcom answers for Http::fake, built from tests/fixtures/Cardcom.
 *
 * The fixtures keep Cardcom's shape; each test overrides the ids and amounts
 * it checks, so a test reads as "Cardcom said X about this page".
 */
final class CardcomFakes
{
    public const CREATE = 'https://secure.cardcom.solutions/api/v11/LowProfile/Create';
    public const RESULT = 'https://secure.cardcom.solutions/api/v11/LowProfile/GetLpResult';

    /** @return array<string, mixed> */
    public static function fixture(string $name, array $overrides = []): array
    {
        $path = base_path('tests/fixtures/Cardcom/'.$name.'.json');
        $data = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

        return array_replace_recursive($data, $overrides);
    }

    public static function response(string $name, array $overrides = [], int $status = 200): PromiseInterface
    {
        return Http::response(self::fixture($name, $overrides), $status);
    }

    public static function wrongApiName(): PromiseInterface
    {
        return self::response('wrong-key', [], 401);
    }

    public static function notLinked(): PromiseInterface
    {
        return self::response('terminal-not-linked', [], 401);
    }

    public static function created(string $lowProfileId, ?string $url = null): PromiseInterface
    {
        return self::response('create-success', [
            'LowProfileId' => $lowProfileId,
            'Url' => $url ?? 'https://secure.cardcom.solutions/External/lowProfileClearing/1000.aspx?LowProfileCode='.$lowProfileId,
        ]);
    }

    /**
     * A paid GetLpResult for one page.
     *
     * @param  array<string, mixed>  $transaction  TranzactionInfo overrides
     * @param  array<string, mixed>  $overrides  top-level overrides
     */
    public static function paid(
        string $lowProfileId,
        string $reference,
        int $terminal,
        float $amount = 180.0,
        array $transaction = [],
        string $fixture = 'get-lp-result-paid',
        array $overrides = [],
    ): PromiseInterface {
        return self::response($fixture, array_replace_recursive([
            'LowProfileId' => $lowProfileId,
            'ReturnValue' => $reference,
            'TerminalNumber' => $terminal,
            'TranzactionInfo' => array_replace([
                'TerminalNumber' => $terminal,
                'Amount' => $amount,
                'FirstPaymentAmount' => $amount,
            ], $transaction),
        ], $overrides));
    }

    public static function pending(string $lowProfileId, string $reference, int $terminal): PromiseInterface
    {
        return self::response('get-lp-result-pending', [
            'LowProfileId' => $lowProfileId,
            'ReturnValue' => $reference,
            'TerminalNumber' => $terminal,
        ]);
    }
}
