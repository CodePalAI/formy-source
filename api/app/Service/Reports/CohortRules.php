<?php

namespace App\Service\Reports;

use InvalidArgumentException;

/**
 * The thresholds a cell of an aggregate report must clear before it is
 * published: enough distinct workspaces, enough events, and no single
 * workspace contributing most of them. A cell that fails is suppressed, never
 * rounded, estimated or filled in.
 */
final class CohortRules
{
    public function __construct(
        public readonly int $minWorkspaces,
        public readonly int $minEvents,
        public readonly float $maxWorkspaceShare,
    ) {
        if ($minWorkspaces < 1 || $minEvents < 1 || $maxWorkspaceShare <= 0.0 || $maxWorkspaceShare > 1.0) {
            throw new InvalidArgumentException('Cohort rules need positive floors and a workspace share in (0, 1].');
        }
    }

    /**
     * The configured floors, optionally raised for one run. A value below the
     * configured floor is refused rather than silently ignored.
     */
    public static function fromConfig(?int $minWorkspaces = null, ?int $minEvents = null): self
    {
        $floorWorkspaces = (int) config('reports.signing.min_workspaces', 50);
        $floorEvents = (int) config('reports.signing.min_events', 1000);
        if (($minWorkspaces !== null && $minWorkspaces < $floorWorkspaces)
            || ($minEvents !== null && $minEvents < $floorEvents)) {
            throw new InvalidArgumentException(sprintf(
                'Cohort floors can only be raised: at least %d workspaces and %d events per cell.',
                $floorWorkspaces,
                $floorEvents,
            ));
        }

        return new self(
            $minWorkspaces ?? $floorWorkspaces,
            $minEvents ?? $floorEvents,
            (float) config('reports.signing.max_workspace_share', 0.25),
        );
    }

    /**
     * Why a cell may not be published, or null when it may.
     *
     * @param array<int|string, int> $byWorkspace events per workspace in the cell
     * @param bool $countsEvents false when the cell counts workspaces, not events
     */
    public function failure(array $byWorkspace, bool $countsEvents = true): ?string
    {
        $events = array_sum($byWorkspace);
        if ($events === 0) {
            // An empty cell says nobody did this; there is no one to protect.
            return null;
        }
        if (count($byWorkspace) < $this->minWorkspaces) {
            return 'min_workspaces';
        }
        if ($countsEvents && $events < $this->minEvents) {
            return 'min_events';
        }
        if ($countsEvents && max($byWorkspace) / $events > $this->maxWorkspaceShare) {
            return 'dominance';
        }

        return null;
    }

    public function toArray(): array
    {
        return [
            'min_workspaces' => $this->minWorkspaces,
            'min_events' => $this->minEvents,
            'max_workspace_share' => $this->maxWorkspaceShare,
        ];
    }
}
