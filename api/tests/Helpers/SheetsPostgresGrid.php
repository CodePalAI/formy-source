<?php

namespace Tests\Helpers;

use App\Models\Integration\FormIntegration;
use Illuminate\Support\Facades\DB;
use RuntimeException;

require_once __DIR__ . '/SheetsProtocolFixture.php';

/** The existing grid fake, persisted on a connection independent of sender transactions. */
final class SheetsPostgresGrid extends SheetsGridFake
{
    private const STATE = ['headers', 'rows', 'metadata', 'batches', 'formats', 'tables', 'columnCount', 'snapshotCount'];

    private int $localSnapshots = 0;

    public function __construct(private FormIntegration $integration)
    {
        parent::__construct([]);
    }

    public static function seed(FormIntegration $integration, SheetsGridFake $grid): void
    {
        DB::table('test_sheets_grid')->insert([
            'integration_id' => $integration->id,
            'state' => json_encode(array_intersect_key(get_object_vars($grid), array_flip(self::STATE)), JSON_THROW_ON_ERROR),
        ]);
    }

    public function snapshot(string $spreadsheetId, int $sheetId): array
    {
        $this->assertTarget($spreadsheetId, $sheetId);
        $this->record('snapshot');
        $snapshot = $this->mutate(fn () => parent::snapshot($spreadsheetId, $sheetId));
        if (++$this->localSnapshots === 2 && SheetsPostgresHarness::$mode === 'pause-prepared') {
            SheetsPostgresHarness::barrier('prepared');
        }

        return $snapshot;
    }

    public function values(string $spreadsheetId, string $range): array
    {
        $this->assertTarget($spreadsheetId, 0);
        $this->record('values');

        return $this->mutate(fn () => parent::values($spreadsheetId, $range));
    }

    public function batch(string $spreadsheetId, array $requests): void
    {
        $this->assertTarget($spreadsheetId, 0);
        $appends = collect($requests)->contains(fn ($request) => isset($request['appendCells']));
        $id = $this->record('batch', $requests, $appends);
        if ($appends && SheetsPostgresHarness::$mode === 'pause-before-commit') {
            SheetsPostgresHarness::barrier('before-commit');
        }
        $this->mutate(function () use ($spreadsheetId, $requests): void {
            parent::batch($spreadsheetId, $requests);
        });
        DB::connection('sheets-pg-remote')->table('test_sheets_transport_calls')->where('id', $id)->update(['committed' => true]);
        if ($appends && in_array(SheetsPostgresHarness::$mode, ['pause-after-commit', 'pause-after-commit-throw'], true)) {
            SheetsPostgresHarness::barrier('after-commit');
            if (SheetsPostgresHarness::$mode === 'pause-after-commit-throw') {
                throw new RuntimeException('Synthetic acknowledgement lost after the remote commit and cleanup.');
            }
        }
    }

    private function assertTarget(string $spreadsheetId, int $sheetId): void
    {
        if ($spreadsheetId !== 'synthetic-pg-' . $this->integration->id || $sheetId !== 0) {
            throw new RuntimeException('Refusing an unexpected spreadsheet or tab in the PostgreSQL fake.');
        }
    }

    private function mutate(callable $operation): mixed
    {
        $connection = DB::connection('sheets-pg-remote');

        return $connection->transaction(function () use ($connection, $operation): mixed {
            $row = $connection->table('test_sheets_grid')->where('integration_id', $this->integration->id)->lockForUpdate()->first();
            if (!$row) {
                throw new RuntimeException('The synthetic spreadsheet was not initialized.');
            }
            $state = json_decode($row->state, true, 512, JSON_THROW_ON_ERROR);
            foreach (self::STATE as $property) {
                $this->$property = $state[$property];
            }
            $result = $operation();
            $connection->table('test_sheets_grid')->where('integration_id', $this->integration->id)->update([
                'state' => json_encode(array_intersect_key(get_object_vars($this), array_flip(self::STATE)), JSON_THROW_ON_ERROR),
            ]);

            return $result;
        });
    }

    private function record(string $operation, ?array $requests = null, bool $appends = false): int
    {
        return DB::connection('sheets-pg-remote')->table('test_sheets_transport_calls')->insertGetId([
            'integration_id' => $this->integration->id,
            'worker' => SheetsPostgresHarness::$worker,
            'operation' => $operation,
            'appends' => $appends,
            'requests' => $requests === null ? null : json_encode($requests, JSON_THROW_ON_ERROR),
        ]);
    }
}
