<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * A house committee's receipt form and its roster, the case batch fill was
 * built for.
 */
final class BatchFillFixtures
{
    public const PAYER = 'payer';
    public const APARTMENT = 'apartment';
    public const AMOUNT = 'amount';
    public const METHOD = 'method';
    public const COVERS = 'covers';
    public const PAID_ON = 'paid_on';
    public const EMAIL = 'email';
    public const NUMBER = 'receipt_no';

    /**
     * @param  array<string, mixed>  $data
     * @param  array<int, array<string, mixed>>  $extraProperties
     */
    public static function receiptForm(TestCase $test, User $user, Workspace $workspace, array $data = [], array $extraProperties = []): Form
    {
        return $test->createForm($user, $workspace, array_replace([
            'visibility' => 'public',
            'properties' => array_merge([
                ['id' => self::NUMBER, 'name' => 'מספר קבלה', 'type' => 'text', 'hidden' => true, 'required' => false, 'generates_auto_increment_id' => true],
                ['id' => self::PAYER, 'name' => 'התקבל מאת', 'type' => 'text', 'hidden' => false, 'required' => true],
                ['id' => self::APARTMENT, 'name' => 'מספר דירה', 'type' => 'text', 'hidden' => false, 'required' => true],
                ['id' => self::AMOUNT, 'name' => 'סכום בשקלים', 'type' => 'number', 'hidden' => false, 'required' => true],
                ['id' => self::METHOD, 'name' => 'אמצעי התשלום', 'type' => 'select', 'hidden' => false, 'required' => true,
                    'select' => ['options' => [
                        ['id' => 'cash', 'name' => 'מזומן'],
                        ['id' => 'cheque', 'name' => "צ'ק"],
                        ['id' => 'transfer', 'name' => 'העברה בנקאית'],
                    ]]],
                ['id' => self::COVERS, 'name' => 'עבור', 'type' => 'text', 'hidden' => false, 'required' => true],
                ['id' => self::PAID_ON, 'name' => 'תאריך קבלת התשלום', 'type' => 'date', 'hidden' => false, 'required' => true],
                ['id' => self::EMAIL, 'name' => 'אימייל', 'type' => 'email', 'hidden' => false, 'required' => false],
            ], $extraProperties),
        ], $data));
    }

    public static function columns(): array
    {
        return [self::PAYER, self::APARTMENT, self::AMOUNT, self::METHOD, self::EMAIL];
    }

    /**
     * @return list<array{key: string, values: array<string, mixed>}>
     */
    public static function rows(int $count = 3): array
    {
        $rows = [];
        for ($i = 1; $i <= $count; $i++) {
            $rows[] = [
                'key' => (string) Str::uuid(),
                'values' => [
                    self::PAYER => "דייר {$i}",
                    self::APARTMENT => (string) $i,
                    self::AMOUNT => $i === 1 ? '1,450' : '₪350',
                    self::METHOD => 'העברה בנקאית',
                    self::EMAIL => "tenant{$i}@example.com",
                ],
            ];
        }

        return $rows;
    }

    public static function shared(): array
    {
        return [
            self::COVERS => 'נובמבר 2026',
            self::PAID_ON => '2026-11-01',
        ];
    }
}
