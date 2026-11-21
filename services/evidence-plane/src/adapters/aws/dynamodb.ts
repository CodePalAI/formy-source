import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
    DeleteCommand,
    DynamoDBDocumentClient,
    GetCommand,
    PutCommand,
    QueryCommand,
    TransactWriteCommand,
    UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type {
    Store,
    StoreCondition,
    StoreItem,
    StoreKey,
    StoreQueryOptions,
    StoreTransactWrite,
    StoreValue,
} from '../../plane/ports.js';
import { StoreConditionFailed, StoreTransactionConflict } from '../../plane/ports.js';

type ExpressionBits = {
    ConditionExpression?: string;
    ExpressionAttributeNames?: Record<string, string>;
    ExpressionAttributeValues?: Record<string, StoreValue>;
};

function normalizeQueryOptions(options?: string | StoreQueryOptions): StoreQueryOptions {
    if (typeof options === 'string') return { prefix: options };
    return options ?? {};
}

function conditionToExpression(condition?: StoreCondition, prefix = 'c'): ExpressionBits {
    if (!condition) return {};
    const names: Record<string, string> = {};
    const values: Record<string, StoreValue> = {};
    let i = 0;
    const walk = (c: StoreCondition): string => {
        if (c.kind === 'exists') return 'attribute_exists(pk)';
        if (c.kind === 'notExists') return 'attribute_not_exists(pk)';
        if (c.kind === 'and') return `(${c.conditions.map(walk).join(' AND ')})`;
        if (c.kind === 'or') return `(${c.conditions.map(walk).join(' OR ')})`;
        const n = `#${prefix}${i}`;
        const v = `:${prefix}${i}`;
        i++;
        names[n] = c.field;
        values[v] = c.value;
        return c.kind === 'equals' ? `${n} = ${v}` : `(attribute_not_exists(${n}) OR ${n} <> ${v})`;
    };
    const out: ExpressionBits = { ConditionExpression: walk(condition) };
    if (Object.keys(names).length) out.ExpressionAttributeNames = names;
    if (Object.keys(values).length) out.ExpressionAttributeValues = values;
    return out;
}

function updateExpression(
    patch: Partial<StoreItem>,
    prefix = 'p',
): ExpressionBits & {
    UpdateExpression: string;
} {
    const entries = Object.entries(patch).filter(([k]) => k !== 'pk' && k !== 'sk');
    const names: Record<string, string> = {};
    const values: Record<string, StoreValue> = {};
    const sets = entries.map(([k, v], i) => {
        const n = `#${prefix}${i}`;
        const val = `:${prefix}${i}`;
        names[n] = k;
        values[val] = v;
        return `${n} = ${val}`;
    });
    return {
        UpdateExpression: `SET ${sets.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
    };
}

function mergeExpressions(...parts: ExpressionBits[]): ExpressionBits {
    const names = Object.assign({}, ...parts.map((p) => p.ExpressionAttributeNames));
    const values = Object.assign({}, ...parts.map((p) => p.ExpressionAttributeValues));
    const out: ExpressionBits = {};
    if (Object.keys(names).length) out.ExpressionAttributeNames = names;
    if (Object.keys(values).length) out.ExpressionAttributeValues = values;
    return out;
}

function mapCondition(error: unknown): never {
    const name =
        typeof error === 'object' && error && 'name' in error
            ? String((error as { name: string }).name)
            : '';
    if (name.includes('ConditionalCheck'))
        throw new StoreConditionFailed('condition failed', 0, ['ConditionalCheckFailed']);
    if (name.includes('TransactionCanceled')) {
        const reasons =
            (error as { CancellationReasons?: { Code?: string }[] }).CancellationReasons?.map(
                (r) => r.Code ?? 'None',
            ) ?? [];
        const conditionalIndex = reasons.findIndex((code) => code === 'ConditionalCheckFailed');
        if (conditionalIndex >= 0)
            throw new StoreConditionFailed(
                'transaction condition failed',
                conditionalIndex,
                reasons,
            );
        if (reasons.some((code) => code === 'TransactionConflict' || code === 'ThrottlingError'))
            throw new StoreTransactionConflict('transaction conflict', reasons);
        throw new StoreConditionFailed('transaction canceled', undefined, reasons);
    }
    throw error;
}

export class DynamoStore implements Store {
    private readonly doc: DynamoDBDocumentClient;

    constructor(
        private readonly tableName: string,
        options: { client?: DynamoDBDocumentClient } = {},
    ) {
        this.doc = options.client ?? DynamoDBDocumentClient.from(new DynamoDBClient({}));
    }

    async get(key: StoreKey): Promise<StoreItem | undefined> {
        const out = await this.doc.send(
            new GetCommand({ TableName: this.tableName, Key: key, ConsistentRead: true }),
        );
        return out.Item as StoreItem | undefined;
    }

    async put(item: StoreItem, condition?: StoreCondition): Promise<void> {
        try {
            await this.doc.send(
                new PutCommand({
                    TableName: this.tableName,
                    Item: item,
                    ...conditionToExpression(condition),
                }),
            );
        } catch (error) {
            mapCondition(error);
        }
    }

    async update(
        key: StoreKey,
        patch: Partial<StoreItem>,
        condition?: StoreCondition,
    ): Promise<StoreItem> {
        const update = updateExpression(patch, 'p');
        const cond = conditionToExpression(condition, 'c');
        const merged = mergeExpressions(update, cond);
        try {
            const out = await this.doc.send(
                new UpdateCommand({
                    TableName: this.tableName,
                    Key: key,
                    UpdateExpression: update.UpdateExpression,
                    ConditionExpression: cond.ConditionExpression,
                    ...merged,
                    ReturnValues: 'ALL_NEW',
                }),
            );
            return out.Attributes as StoreItem;
        } catch (error) {
            mapCondition(error);
        }
    }

    async delete(key: StoreKey, condition?: StoreCondition): Promise<void> {
        try {
            await this.doc.send(
                new DeleteCommand({
                    TableName: this.tableName,
                    Key: key,
                    ...conditionToExpression(condition),
                }),
            );
        } catch (error) {
            mapCondition(error);
        }
    }

    async transactWrite(ops: StoreTransactWrite[]): Promise<void> {
        try {
            const TransactItems = ops.map((op) => {
                if (op.kind === 'check')
                    return {
                        ConditionCheck: {
                            TableName: this.tableName,
                            Key: op.key,
                            ...conditionToExpression(op.condition, 'c'),
                        },
                    };
                if (op.kind === 'put')
                    return {
                        Put: {
                            TableName: this.tableName,
                            Item: op.item,
                            ...conditionToExpression(op.condition, 'c'),
                        },
                    };
                if (op.kind === 'delete')
                    return {
                        Delete: {
                            TableName: this.tableName,
                            Key: op.key,
                            ...conditionToExpression(op.condition, 'c'),
                        },
                    };
                const update = updateExpression(op.patch, 'p');
                const cond = conditionToExpression(op.condition, 'c');
                return {
                    Update: {
                        TableName: this.tableName,
                        Key: op.key,
                        UpdateExpression: update.UpdateExpression,
                        ConditionExpression: cond.ConditionExpression,
                        ...mergeExpressions(update, cond),
                    },
                };
            });
            await this.doc.send(new TransactWriteCommand({ TransactItems } as never));
        } catch (error) {
            mapCondition(error);
        }
    }

    async query(pk: string, options?: string | StoreQueryOptions): Promise<StoreItem[]> {
        const opts = normalizeQueryOptions(options);
        const items: StoreItem[] = [];
        let ExclusiveStartKey: Record<string, unknown> | undefined;
        do {
            const names: Record<string, string> = { '#pk': 'pk' };
            const values: Record<string, StoreValue> = { ':pk': pk };
            let keyCondition = '#pk = :pk';
            const range: string[] = [];
            if (opts.prefix) {
                names['#sk'] = 'sk';
                values[':prefix'] = opts.prefix;
                range.push('begins_with(#sk, :prefix)');
            } else if (opts.skGte && opts.skLte) {
                names['#sk'] = 'sk';
                values[':gte'] = opts.skGte;
                values[':lte'] = opts.skLte;
                range.push('#sk BETWEEN :gte AND :lte');
            } else if (opts.skGte) {
                names['#sk'] = 'sk';
                values[':gte'] = opts.skGte;
                range.push('#sk >= :gte');
            } else if (opts.skLte) {
                names['#sk'] = 'sk';
                values[':lte'] = opts.skLte;
                range.push('#sk <= :lte');
            }
            if (range.length) keyCondition += ` AND ${range.join(' AND ')}`;
            const out = await this.doc.send(
                new QueryCommand({
                    TableName: this.tableName,
                    KeyConditionExpression: keyCondition,
                    ExpressionAttributeNames: names,
                    ExpressionAttributeValues: values,
                    ConsistentRead: true,
                    Limit: opts.limit,
                    ExclusiveStartKey,
                }),
            );
            items.push(...((out.Items ?? []) as StoreItem[]));
            ExclusiveStartKey =
                opts.limit && items.length >= opts.limit ? undefined : out.LastEvaluatedKey;
        } while (ExclusiveStartKey);
        return opts.limit ? items.slice(0, opts.limit) : items;
    }
}
