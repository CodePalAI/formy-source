<?php

namespace Tests\Helpers;

use Closure;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Support\Facades\DB;
use League\Flysystem\UnableToWriteFile;
use RuntimeException;

final class McpExportTestDisk extends FilesystemAdapter
{
    public int $writes = 0;

    public int $reads = 0;

    public int $deletes = 0;

    public bool $loseWriteAcknowledgement = false;

    public bool $failDeletion = false;

    public ?Closure $afterWrite = null;

    public ?Closure $beforeRead = null;

    public function put($path, $contents, $options = [])
    {
        $this->outsideTransaction();
        $this->writes++;
        $written = parent::put($path, $contents, $options);
        if ($this->afterWrite !== null) {
            ($this->afterWrite)();
        }
        if ($this->loseWriteAcknowledgement) {
            throw UnableToWriteFile::atLocation('synthetic-acknowledgement-loss');
        }

        return $written;
    }

    public function readStream($path)
    {
        $this->outsideTransaction();
        $this->reads++;
        if ($this->beforeRead !== null) {
            ($this->beforeRead)();
        }

        return parent::readStream($path);
    }

    public function delete($paths)
    {
        $this->outsideTransaction();
        $this->deletes++;
        if ($this->failDeletion) {
            return false;
        }

        return parent::delete($paths);
    }

    private function outsideTransaction(): void
    {
        if (DB::transactionLevel() !== 0) {
            throw new RuntimeException('Private file I/O must not retain authority/domain database locks.');
        }
    }
}
