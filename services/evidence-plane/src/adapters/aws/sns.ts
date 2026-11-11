import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { JsonValue } from '../../core/index.js';
import type { Alerts } from '../../plane/ports.js';

export class SnsAlerts implements Alerts {
    private readonly client = new SNSClient({});
    constructor(private readonly topicArn: string) {}
    async publish(subject: string, message: JsonValue): Promise<void> {
        await this.client.send(
            new PublishCommand({
                TopicArn: this.topicArn,
                Subject: subject.slice(0, 100),
                Message: JSON.stringify(message),
            }),
        );
    }
}
