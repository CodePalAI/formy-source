#!/usr/bin/env php
<?php

// Reuse the existing container, database-identity, cache and cleanup guards.
define('FORMY_SHEETS_POSTGRES_QUEUE', true);
require __DIR__ . '/test-drive-postgres.php';
