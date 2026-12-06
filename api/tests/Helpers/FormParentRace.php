<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Closure;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class FormParentRace
{
    /** Each preparation runs on an independent connection before the shared start barrier. */
    public static function run(int $formId, string $first, array $prepare, ?Closure $holdRoot = null): array
    {
        expect(array_keys($prepare))->toContain($first)
            ->and($prepare)->toHaveCount(2)
            ->and(DB::transactionLevel())->toBe(0);
        $ordered = [$first => $prepare[$first]] + $prepare;
        $children = $names = [];
        DB::disconnect('pgsql');
        try {
            foreach ($ordered as $writer => $setup) {
                $name = 'form-parent-race-'.getmypid().'-'.count($children);
                $names[] = $name;
                $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
                expect($sockets)->toBeArray();
                $pid = pcntl_fork();
                expect($pid)->not->toBe(-1);
                if ($pid === 0) {
                    fclose($sockets[0]);
                    DB::purge('pgsql');
                    DB::select("select set_config('application_name', ?, false)", [$name]);
                    DB::statement("set lock_timeout = '15s'");
                    DB::statement("set statement_timeout = '20s'");
                    try {
                        $action = $setup();
                        fwrite($sockets[1], "ready\n");
                        if (trim((string) fgets($sockets[1])) !== 'go') {
                            throw new RuntimeException('Missing parent-write race barrier.');
                        }
                        $result = $action();
                    } catch (ModelNotFoundException) {
                        $result = ['status' => 404];
                    } catch (AuthorizationException) {
                        $result = ['status' => 403];
                    } catch (HttpExceptionInterface $exception) {
                        $result = ['status' => $exception->getStatusCode()];
                    } catch (Throwable $exception) {
                        $result = ['status' => 500, 'error_class' => $exception::class];
                    }
                    fwrite($sockets[1], json_encode($result, JSON_THROW_ON_ERROR)."\n");
                    fclose($sockets[1]);
                    DB::disconnect('pgsql');
                    exit(0);
                }
                fclose($sockets[1]);
                stream_set_timeout($sockets[0], 25);
                $children[] = ['pid' => $pid, 'socket' => $sockets[0], 'writer' => $writer];
            }
            foreach ($children as $child) {
                expect(fgets($child['socket']))->toBe("ready\n");
            }
            DB::beginTransaction();
            if ($holdRoot) {
                $holdRoot();
            } else {
                Form::whereKey($formId)->lockForUpdate()->firstOrFail();
            }
            foreach ($children as $index => $child) {
                fwrite($child['socket'], "go\n");
                if ($index === 0) {
                    self::waitForLocks([$names[0]], 1);
                }
            }
            self::waitForLocks($names, 2);
            DB::commit();
            $results = [];
            foreach ($children as $child) {
                $results[$child['writer']] = json_decode((string) fgets($child['socket']), true, flags: JSON_THROW_ON_ERROR);
            }

            return $results;
        } finally {
            while (DB::transactionLevel() > 0) {
                DB::rollBack();
            }
            foreach ($children as $child) {
                fclose($child['socket']);
                pcntl_waitpid($child['pid'], $status);
            }
        }
    }

    public static function waitForLocks(array $names, int $expected): void
    {
        $deadline = microtime(true) + 10;
        do {
            DB::select('select pg_stat_clear_snapshot()');
            $waiting = DB::table('pg_stat_activity')->whereIn('application_name', $names)
                ->where('wait_event_type', 'Lock')->count();
            if ($waiting === $expected) {
                break;
            }
            usleep(20_000);
        } while (microtime(true) < $deadline);
        expect($waiting)->toBe($expected, 'Independent writers must visibly overlap on real PostgreSQL locks.');
    }
}
