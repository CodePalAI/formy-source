<?php

namespace App\Service\Studio\Power;

/**
 * How many engines and documents workers Studio should run: a pure function
 * of the switch, the clock and the demand, so every rule is testable without
 * ECS.
 *
 *   fixed      the deploy's counts. Anything running above them stays while
 *              a job or an engine call is in hand, then goes.
 *   otherwise  a floor of one engine and one worker in business hours
 *              (`auto`), always (`always_on`), or after anything needed
 *              Studio in the last `sleep_after_minutes`; none otherwise.
 *              With work queued it scales out (one worker per
 *              `jobs_per_worker` queued documents, engines enough for the
 *              workers) and never in. Idle for `cool_down_minutes`, it goes
 *              back to the floor.
 */
final class StudioPowerPolicy
{
    public static function decide(PowerConfig $config, PowerInputs $in): PowerDecision
    {
        if ($in->mode === StudioPowerMode::Fixed) {
            return self::fixed($config, $in);
        }

        $inHours = $in->mode === StudioPowerMode::AlwaysOn
            || ($in->mode === StudioPowerMode::Auto && $config->inBusinessHours($in->now));
        $idle = $in->idleSeconds();
        $recent = $idle !== null && $idle < $config->sleepAfterMinutes * 60;
        $floor = $inHours || $recent || $in->busy() ? [1, 1] : [0, 0];
        $current = [$in->engines, $in->workers];

        if ($in->busy()) {
            $target = self::fit($config, self::atLeast($current, self::atLeast(self::sizeFor($config, $in->backlog + $in->reserved), $floor)));

            return new PowerDecision($target[0], $target[1], $target === $current ? 'busy' : 'load', $inHours);
        }

        if ($idle !== null && $idle < $config->coolDownMinutes * 60) {
            $target = self::fit($config, self::atLeast($current, $floor));

            return new PowerDecision($target[0], $target[1], $target === $current ? 'cooling_down' : 'baseline', $inHours);
        }

        if ($floor === [0, 0]) {
            return new PowerDecision(0, 0, $current === [0, 0] ? 'asleep' : 'sleeping', $inHours);
        }

        return new PowerDecision($floor[0], $floor[1], 'baseline', $inHours);
    }

    /**
     * Engines and workers for this many queued documents: a worker per
     * `jobs_per_worker`, engines enough to take them, within the caps.
     *
     * @return array{0: int, 1: int}
     */
    public static function sizeFor(PowerConfig $config, int $jobs): array
    {
        $workers = min($config->maxWorkers, $config->maxEngines * $config->enginePool, max(1, (int) ceil(max(0, $jobs) / $config->jobsPerWorker)));

        return [min($config->maxEngines, max(1, (int) ceil($workers / $config->enginePool))), $workers];
    }

    private static function fixed(PowerConfig $config, PowerInputs $in): PowerDecision
    {
        // Above the deploy's counts (left from a scale-out before the switch
        // went to fixed), a task may be the one holding a job or answering a
        // call; ECS would pick which to stop. Hold until nothing is in hand.
        $engines = $in->engines > $config->fixedEngines && $in->working() ? $in->engines : $config->fixedEngines;
        $workers = $in->workers > $config->fixedWorkers && $in->working() ? $in->workers : $config->fixedWorkers;
        $holding = $engines !== $config->fixedEngines || $workers !== $config->fixedWorkers;

        return new PowerDecision($engines, $workers, $holding ? 'fixed_holding' : 'fixed');
    }

    /**
     * Engines enough for the workers (each engine takes `enginePool`
     * documents at once), within the engine cap.
     *
     * @param  array{0: int, 1: int}  $target
     * @return array{0: int, 1: int}
     */
    private static function fit(PowerConfig $config, array $target): array
    {
        [$engines, $workers] = $target;
        if ($workers > 0) {
            $engines = max($engines, min($config->maxEngines, (int) ceil($workers / $config->enginePool)));
        }

        return [$engines, $workers];
    }

    /**
     * @param  array{0: int, 1: int}  $a
     * @param  array{0: int, 1: int}  $b
     * @return array{0: int, 1: int}
     */
    private static function atLeast(array $a, array $b): array
    {
        return [max($a[0], $b[0]), max($a[1], $b[1])];
    }
}
