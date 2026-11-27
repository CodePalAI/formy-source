<?php

namespace Tests\Helpers;

use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use Closure;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Filesystem\FilesystemManager;

/** Real local adapter with deterministic process barriers; never an in-memory fake. */
final class SubmissionFileTestFilesystem extends FilesystemManager
{
    public function __construct($app, private readonly Closure $barrier, private readonly bool $partialWrite = false)
    {
        parent::__construct($app);
    }

    public function build($config)
    {
        $actual = parent::build($config);

        return new class ($actual, $config, $this->barrier, $this->partialWrite) extends FilesystemAdapter {
            public function __construct(FilesystemAdapter $actual, array $config, private Closure $barrier, private bool $partialWrite)
            {
                parent::__construct($actual->getDriver(), $actual->getAdapter(), $config);
            }

            public function put($path, $contents, $options = [])
            {
                SubmissionFileStripes::assertOutside();
                ($this->barrier)('before_write');
                if ($this->partialWrite) {
                    parent::put($path, substr($contents, 0, 2), $options);
                    ($this->barrier)('partial_write');
                }
                $result = parent::put($path, $contents, $options);
                ($this->barrier)('after_write');

                return $result;
            }

            public function readStream($path)
            {
                SubmissionFileStripes::assertOutside();
                ($this->barrier)('before_read');
                $stream = parent::readStream($path);
                ($this->barrier)('read_open');

                return $stream;
            }

            public function delete($paths)
            {
                SubmissionFileStripes::assertOutside();
                ($this->barrier)('before_erase');
                $result = parent::delete($paths);
                ($this->barrier)('after_erase');

                return $result;
            }
        };
    }
}
