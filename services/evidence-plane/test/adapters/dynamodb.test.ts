import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
    DynamoDBDocumentClient,
    GetCommand,
    QueryCommand,
    TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { DynamoStore } from '../../src/adapters/aws/dynamodb.js';
import { StoreConditionFailed, StoreTransactionConflict } from '../../src/plane/ports.js';

describe('DynamoDB adapter invariants', () => {
    afterEach(() => mockClient(DynamoDBDocumentClient).restore());
    it('uses consistent reads and paginates queries', async () => {
        const docMock = mockClient(DynamoDBDocumentClient);
        docMock.on(GetCommand).resolves({ Item: { pk: 'P', sk: 'A' } });
        docMock
            .on(QueryCommand)
            .resolvesOnce({ Items: [{ pk: 'P', sk: 'A' }], LastEvaluatedKey: { pk: 'P', sk: 'A' } })
            .resolvesOnce({ Items: [{ pk: 'P', sk: 'B' }] });
        const store = new DynamoStore('table', {
            client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
        });
        await store.get({ pk: 'P', sk: 'A' });
        expect(docMock.commandCalls(GetCommand)[0]?.args[0].input.ConsistentRead).toBe(true);
        await expect(store.query('P')).resolves.toHaveLength(2);
        const firstQuery = docMock.commandCalls(QueryCommand)[0]?.args[0].input;
        expect(firstQuery?.ConsistentRead).toBe(true);
        expect(firstQuery?.KeyConditionExpression).toBe('#pk = :pk');
    });

    it('maps cancellation reasons to condition indexes and transaction conflicts', async () => {
        const docMock = mockClient(DynamoDBDocumentClient);
        const store = new DynamoStore('table', {
            client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
        });
        docMock.on(TransactWriteCommand).rejectsOnce(
            Object.assign(new Error('cancelled'), {
                name: 'TransactionCanceledException',
                CancellationReasons: [{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }],
            }),
        );
        await expect(
            store.transactWrite([
                { kind: 'put', item: { pk: 'P', sk: 'A' } },
                { kind: 'put', item: { pk: 'P', sk: 'B' }, condition: { kind: 'notExists' } },
            ]),
        ).rejects.toMatchObject({ index: 1, reasons: ['None', 'ConditionalCheckFailed'] });

        docMock.reset();
        const conflictStore = new DynamoStore('table', {
            client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
        });
        docMock.on(TransactWriteCommand).rejects(
            Object.assign(new Error('conflict'), {
                name: 'TransactionCanceledException',
                CancellationReasons: [{ Code: 'TransactionConflict' }],
            }),
        );
        await expect(
            conflictStore.transactWrite([{ kind: 'put', item: { pk: 'P', sk: 'C' } }]),
        ).rejects.toBeInstanceOf(StoreTransactionConflict);
    });
});

const localEndpoint = process.env.DYNAMODB_LOCAL_ENDPOINT;
const describeLocal = localEndpoint ? describe : describe.skip;

describeLocal('DynamoDB Local plane store invariants', () => {
    const tableName = `evidence_plane_${process.pid}_${Date.now()}`;
    const raw = new DynamoDBClient({
        endpoint: localEndpoint as string,
        region: 'il-central-1',
        credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    });
    const client = DynamoDBDocumentClient.from(raw);
    const store = new DynamoStore(tableName, { client });

    beforeAll(async () => {
        await raw.send(
            new CreateTableCommand({
                TableName: tableName,
                BillingMode: 'PAY_PER_REQUEST',
                AttributeDefinitions: [
                    { AttributeName: 'pk', AttributeType: 'S' },
                    { AttributeName: 'sk', AttributeType: 'S' },
                ],
                KeySchema: [
                    { AttributeName: 'pk', KeyType: 'HASH' },
                    { AttributeName: 'sk', KeyType: 'RANGE' },
                ],
            }),
        );
    });

    afterAll(async () => {
        await raw.send(new DeleteTableCommand({ TableName: tableName })).catch(() => undefined);
    });

    it('queries with no prefix, merges update conditions, and reports transaction indexes', async () => {
        await store.put({ pk: 'P', sk: 'A', state: 'old' });
        await store.put({ pk: 'P', sk: 'B', state: 'old' });
        await expect(store.query('P')).resolves.toHaveLength(2);
        await store.transactWrite([
            {
                kind: 'update',
                key: { pk: 'P', sk: 'A' },
                patch: { state: 'new' },
                condition: { kind: 'equals', field: 'state', value: 'old' },
            },
        ]);
        await expect(store.get({ pk: 'P', sk: 'A' })).resolves.toMatchObject({ state: 'new' });
        await expect(
            store.transactWrite([
                { kind: 'put', item: { pk: 'P', sk: 'C' } },
                {
                    kind: 'update',
                    key: { pk: 'P', sk: 'A' },
                    patch: { state: 'bad' },
                    condition: { kind: 'equals', field: 'state', value: 'old' },
                },
            ]),
        ).rejects.toBeInstanceOf(StoreConditionFailed);
        await expect(
            store.transactWrite([
                { kind: 'put', item: { pk: 'P', sk: 'D' } },
                {
                    kind: 'update',
                    key: { pk: 'P', sk: 'A' },
                    patch: { state: 'bad' },
                    condition: { kind: 'equals', field: 'state', value: 'old' },
                },
            ]),
        ).rejects.toMatchObject({ index: 1 });
    });
});
