import type { Alerts } from './ports.js';
import type { JsonValue } from '../core/index.js';

export class ConsoleAlerts implements Alerts {
    async publish(subject: string, message: JsonValue): Promise<void> {
        console.log(JSON.stringify({ level: 'alert', subject, message }));
    }
}
