<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Builder;
use LogicException;

class FormBuilder extends Builder
{
    private bool $definitionWrite = false;

    public function forDefinitionWrite(): static
    {
        $this->definitionWrite = true;

        return $this;
    }

    public function update(array $values)
    {
        $this->assertOperationalColumns(array_keys($values));
        return parent::update($values);
    }

    public function increment($column, $amount = 1, array $extra = [])
    {
        $this->assertOperationalColumns([$column, ...array_keys($extra)]);
        return parent::increment($column, $amount, $extra);
    }

    public function decrement($column, $amount = 1, array $extra = [])
    {
        $this->assertOperationalColumns([$column, ...array_keys($extra)]);
        return parent::decrement($column, $amount, $extra);
    }

    public function incrementEach(array $columns, array $extra = [])
    {
        $this->assertOperationalColumns([...array_keys($columns), ...array_keys($extra)]);
        return $this->toBase()->incrementEach($columns, $extra);
    }

    public function decrementEach(array $columns, array $extra = [])
    {
        $this->assertOperationalColumns([...array_keys($columns), ...array_keys($extra)]);
        return $this->toBase()->decrementEach($columns, $extra);
    }

    public function upsert(array $values, $uniqueBy, $update = null)
    {
        if ($values !== []) {
            foreach (is_array(reset($values)) ? $values : [$values] as $row) {
                $this->assertOperationalColumns(array_keys($row));
            }
            $this->assertOperationalColumns(array_map(
                fn ($key, $value) => is_int($key) ? $value : $key,
                array_keys($update ?? []),
                array_values($update ?? []),
            ));
        }
        return parent::upsert($values, $uniqueBy, $update);
    }

    public function forceDelete()
    {
        if (!$this->definitionWrite) {
            throw new LogicException('Form deletion requires a revision-checked model or operation.');
        }
        return parent::forceDelete();
    }

    private function assertOperationalColumns(array $columns): void
    {
        if ($this->definitionWrite) {
            return;
        }
        $columns = array_map(function ($column) {
            if (!is_string($column)) {
                throw new LogicException('Form definition columns cannot be dynamic expressions.');
            }
            return last(explode('.', explode('->', $column, 2)[0]));
        }, $columns);
        if (array_intersect($columns, $this->model->definitionKeys()) !== []) {
            throw new LogicException('Form definitions must be saved through a revision-checked model or operation.');
        }
    }
}
