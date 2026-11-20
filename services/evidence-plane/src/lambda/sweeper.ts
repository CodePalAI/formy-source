import { httpHandler } from './shared.js';

export const handler = (
    event: Parameters<typeof httpHandler>[1],
    context: Parameters<typeof httpHandler>[2],
) => httpHandler('sweeper', event, context);
