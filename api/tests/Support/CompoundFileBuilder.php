<?php

namespace Tests\Support;

/**
 * Builds Compound File Binary containers and legacy .doc documents in memory.
 *
 * The suite has no real .doc to read and no converter to make one, so the
 * fixtures are written here from the format specification. Writing them by hand
 * carries an obvious risk — a misreading of the spec would be baked into both
 * the writer and the reader, and the tests would pass on a file Word could not
 * open — so the container half is additionally checked against an .xls written
 * by PhpSpreadsheet, which is the same container produced by third-party code.
 */
class CompoundFileBuilder
{
    public const SECTOR = 512;

    public const MINI_SECTOR = 64;

    public const MINI_CUTOFF = 4096;

    private const END_OF_CHAIN = 0xFFFFFFFE;

    private const FREE = 0xFFFFFFFF;

    private const FAT_SECTOR = 0xFFFFFFFD;

    /**
     * @param  array<string, string>  $streams  name => contents
     */
    public static function build(array $streams): string
    {
        $mini = [];
        $big = [];

        foreach ($streams as $name => $contents) {
            if (strlen($contents) < self::MINI_CUTOFF) {
                $mini[$name] = $contents;
            } else {
                $big[$name] = $contents;
            }
        }

        // Pack the small streams into one container, each starting on a mini
        // sector boundary.
        $container = '';
        $miniStart = [];
        $miniFat = [];

        foreach ($mini as $name => $contents) {
            $start = intdiv(strlen($container), self::MINI_SECTOR);
            $miniStart[$name] = $start;
            $count = max(1, (int) ceil(strlen($contents) / self::MINI_SECTOR));

            for ($i = 0; $i < $count; $i++) {
                $miniFat[$start + $i] = $i === $count - 1 ? self::END_OF_CHAIN : $start + $i + 1;
            }

            $container .= $contents . str_repeat("\0", self::pad(strlen($contents), self::MINI_SECTOR));
        }

        $directoryEntries = 1 + count($streams); // root plus one per stream
        $directorySectors = max(1, (int) ceil($directoryEntries / 4));
        $miniFatSectors = $miniFat === [] ? 0 : (int) ceil((max(array_keys($miniFat)) + 1) / 128);
        $containerSectors = (int) ceil(strlen($container) / self::SECTOR);

        $bigSectors = [];

        foreach ($big as $name => $contents) {
            $bigSectors[$name] = (int) ceil(strlen($contents) / self::SECTOR);
        }

        $payloadSectors = $directorySectors + $miniFatSectors + $containerSectors + array_sum($bigSectors);

        // The FAT has to describe itself, so the count is resolved by iteration.
        $fatSectors = 1;

        while (true) {
            $needed = max(1, (int) ceil(($payloadSectors + $fatSectors) / 128));

            if ($needed <= $fatSectors) {
                break;
            }

            $fatSectors = $needed;
        }

        // Assign sector numbers in a fixed order.
        $next = 0;
        $directoryStart = $next;
        $next += $directorySectors;

        $miniFatStart = $miniFatSectors > 0 ? $next : self::END_OF_CHAIN;
        $next += $miniFatSectors;

        $containerStart = $containerSectors > 0 ? $next : self::END_OF_CHAIN;
        $next += $containerSectors;

        $bigStart = [];

        foreach ($big as $name => $contents) {
            $bigStart[$name] = $bigSectors[$name] > 0 ? $next : self::END_OF_CHAIN;
            $next += $bigSectors[$name];
        }

        $fatStart = $next;
        $next += $fatSectors;

        $totalSectors = $next;

        // Build the FAT: every allocated sector points at its successor.
        $fat = array_fill(0, $totalSectors, self::FREE);

        $link = function (int $start, int $count) use (&$fat) {
            for ($i = 0; $i < $count; $i++) {
                $fat[$start + $i] = $i === $count - 1 ? self::END_OF_CHAIN : $start + $i + 1;
            }
        };

        $link($directoryStart, $directorySectors);

        if ($miniFatSectors > 0) {
            $link($miniFatStart, $miniFatSectors);
        }

        if ($containerSectors > 0) {
            $link($containerStart, $containerSectors);
        }

        foreach ($big as $name => $contents) {
            if ($bigSectors[$name] > 0) {
                $link($bigStart[$name], $bigSectors[$name]);
            }
        }

        for ($i = 0; $i < $fatSectors; $i++) {
            $fat[$fatStart + $i] = self::FAT_SECTOR;
        }

        // Directory entries.
        $directory = self::entry('Root Entry', 5, $containerStart, strlen($container));

        foreach ($streams as $name => $contents) {
            $start = $miniStart[$name] ?? $bigStart[$name];
            $directory .= self::entry($name, 2, $start, strlen($contents));
        }

        $directory .= str_repeat("\0", self::pad(strlen($directory), self::SECTOR));

        // Mini FAT sectors.
        $miniFatData = '';

        if ($miniFatSectors > 0) {
            $highest = max(array_keys($miniFat));

            for ($i = 0; $i <= $highest; $i++) {
                $miniFatData .= pack('V', $miniFat[$i] ?? self::FREE);
            }

            $miniFatData .= str_repeat("\xFF", self::pad(strlen($miniFatData), self::SECTOR));
        }

        // FAT sectors.
        $fatData = '';

        foreach ($fat as $entry) {
            $fatData .= pack('V', $entry);
        }

        $fatData .= str_repeat("\xFF", self::pad(strlen($fatData), self::SECTOR));

        // Assemble, in the order the sectors were assigned.
        $body = $directory . $miniFatData
            . $container . str_repeat("\0", self::pad(strlen($container), self::SECTOR));

        foreach ($big as $name => $contents) {
            $body .= $contents . str_repeat("\0", self::pad(strlen($contents), self::SECTOR));
        }

        $body .= $fatData;

        return self::header($directoryStart, $miniFatStart, $miniFatSectors, $fatStart, $fatSectors) . $body;
    }

    private static function header(
        int $directoryStart,
        int $miniFatStart,
        int $miniFatSectors,
        int $fatStart,
        int $fatSectors
    ): string {
        $header = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";  // signature
        $header .= str_repeat("\0", 16);                // CLSID
        $header .= pack('v', 0x003E);                   // minor version
        $header .= pack('v', 0x0003);                   // major version
        $header .= pack('v', 0xFFFE);                   // little endian
        $header .= pack('v', 9);                        // sector shift: 512
        $header .= pack('v', 6);                        // mini sector shift: 64
        $header .= str_repeat("\0", 6);                 // reserved
        $header .= pack('V', 0);                        // directory sector count (v3: 0)
        $header .= pack('V', $fatSectors);              // FAT sector count
        $header .= pack('V', $directoryStart);          // first directory sector
        $header .= pack('V', 0);                        // transaction signature
        $header .= pack('V', self::MINI_CUTOFF);        // mini stream cutoff
        $header .= pack('V', $miniFatStart);            // first mini FAT sector
        $header .= pack('V', $miniFatSectors);          // mini FAT sector count
        $header .= pack('V', self::END_OF_CHAIN);       // first DIFAT sector
        $header .= pack('V', 0);                        // DIFAT sector count

        // DIFAT: the first 109 FAT sector numbers.
        for ($i = 0; $i < 109; $i++) {
            $header .= pack('V', $i < $fatSectors ? $fatStart + $i : self::FREE);
        }

        return $header;
    }

    private static function entry(string $name, int $type, int $start, int $size): string
    {
        $utf16 = mb_convert_encoding($name, 'UTF-16LE', 'UTF-8') . "\0\0";

        $entry = str_pad($utf16, 64, "\0");
        $entry .= pack('v', strlen($utf16));  // name length, including terminator
        $entry .= chr($type);                 // object type
        $entry .= chr(1);                     // colour: black
        $entry .= pack('V', 0xFFFFFFFF);      // left sibling
        $entry .= pack('V', 0xFFFFFFFF);      // right sibling
        $entry .= pack('V', 0xFFFFFFFF);      // child
        $entry .= str_repeat("\0", 16);       // CLSID
        $entry .= pack('V', 0);               // state bits
        $entry .= str_repeat("\0", 16);       // creation / modification time
        $entry .= pack('V', $start);          // starting sector
        $entry .= pack('V', $size);           // stream size, low
        $entry .= pack('V', 0);               // stream size, high

        return $entry;
    }

    private static function pad(int $length, int $boundary): int
    {
        return ($boundary - ($length % $boundary)) % $boundary;
    }

    /**
     * A legacy Word document carrying the given paragraphs.
     *
     * @param  bool  $compressed  Store the text byte-packed rather than UTF-16.
     */
    public static function wordDocument(array $paragraphs, bool $compressed = false, bool $padDocument = false): string
    {
        $text = implode("\r", $paragraphs) . "\r";

        if ($compressed) {
            $encoded = mb_convert_encoding($text, 'Windows-1252', 'UTF-8');
            $characters = strlen($encoded);
        } else {
            $encoded = mb_convert_encoding($text, 'UTF-16LE', 'UTF-8');
            $characters = intdiv(strlen($encoded), 2);
        }

        // The FIB, then the text immediately after it.
        $textOffset = 2048;

        $fib = str_repeat("\0", $textOffset);
        $fib = substr_replace($fib, pack('v', 0xA5EC), 0x00, 2);  // wIdent
        $fib = substr_replace($fib, pack('v', 193), 0x02, 2);     // nFib: Word 97
        $fib = substr_replace($fib, pack('v', 0x0200), 0x0A, 2);  // flags: use 1Table
        $fib = substr_replace($fib, pack('V', $textOffset), 0x18, 4);               // fcMin
        $fib = substr_replace($fib, pack('V', $textOffset + $characters), 0x1C, 4); // fcMac

        $document = $fib . $encoded;

        if ($padDocument) {
            // Push the document stream past the mini-stream cutoff so it is
            // allocated in full sectors rather than packed into the container.
            $document .= str_repeat("\0", max(0, self::MINI_CUTOFF * 2 - strlen($document)));
        }

        // One piece covering the whole text.
        $fc = $compressed ? (($textOffset * 2) | 0x40000000) : $textOffset;

        $pieceTable = pack('V', 0) . pack('V', $characters);         // character positions
        $pieceTable .= pack('v', 0) . pack('V', $fc) . pack('v', 0); // the descriptor

        $clx = "\x02" . pack('V', strlen($pieceTable)) . $pieceTable;

        $document = substr_replace($document, pack('V', 0), 0x01A2, 4);              // fcClx
        $document = substr_replace($document, pack('V', strlen($clx)), 0x01A6, 4);   // lcbClx

        return self::build([
            'WordDocument' => $document,
            '1Table' => $clx,
        ]);
    }
}
