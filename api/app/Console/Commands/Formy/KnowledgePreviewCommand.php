<?php

namespace App\Console\Commands\Formy;

use App\Service\AI\FormChat\ProductAvailability;
use App\Service\AI\FormChat\ProductKnowledge;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use Illuminate\Console\Command;

/**
 * Show what the form assistant would be told about the product for a message.
 *
 * The knowledge it answers from is chosen per turn from the capability
 * manifest, so "why did it not know about X?" has a mechanical answer: X was
 * not selected for that wording, or was selected and resolved as unavailable
 * for that plan. This prints both, free of any model call, so a new entry's
 * `asks` and `keywords` can be checked against the questions owners really
 * ask before a single billed eval runs.
 */
class KnowledgePreviewCommand extends Command
{
    protected $signature = 'formy:knowledge
        {message : The owner\'s message}
        {--previous= : The owner\'s previous message, for a follow-up}
        {--without=* : A plan feature this owner does not have}
        {--available=* : A deployment switch that is on (every other one is off)}
        {--full : Print the rendered block, not only the selected ids}';

    protected $description = 'Preview which product knowledge the form assistant is given for a message (no model call).';

    public function handle(): int
    {
        $history = is_string($this->option('previous')) && $this->option('previous') !== ''
            ? [['role' => 'user', 'content' => $this->option('previous')]]
            : [];

        $features = [];
        foreach (GeneratedFormCapabilities::featureKeys() as $feature) {
            $features[$feature] = ! in_array($feature, (array) $this->option('without'), true);
        }
        $availability = array_fill_keys(ProductAvailability::SWITCHES, false);
        foreach ((array) $this->option('available') as $switch) {
            $availability[$switch] = true;
        }
        $params = [
            GeneratedFormCapabilities::PARAM_KEY => $features,
            ProductAvailability::PARAM_KEY => $availability,
        ];

        $message = (string) $this->argument('message');
        $selected = ProductKnowledge::select($message, $history);

        $this->line('Selected: ' . ($selected === [] ? '(none)' : implode(', ', $selected)));
        if ($this->option('full')) {
            $this->line(ProductKnowledge::render($message, $history, $params));
        }

        return self::SUCCESS;
    }
}
