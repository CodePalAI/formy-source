function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function withAnswers<T>(body: T): T | (T & { answers: Record<string, unknown> }) {
  if (!isRecord(body)) {
    return body;
  }
  const data = body.data;
  if (!isRecord(data)) {
    return { ...body, answers: {} } as T & { answers: Record<string, unknown> };
  }

  const answers: Record<string, unknown> = {};
  for (const [fieldId, answer] of Object.entries(data)) {
    if (!isRecord(answer)) {
      continue;
    }
    const rawName = typeof answer.name === 'string' ? answer.name.trim() : '';
    const baseKey = rawName || fieldId;
    const key = Object.prototype.hasOwnProperty.call(answers, baseKey) ? `${baseKey} (${fieldId})` : baseKey;
    Object.defineProperty(answers, key, {
      value: Object.prototype.hasOwnProperty.call(answer, 'value') ? answer.value : null,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return { ...body, answers } as T & { answers: Record<string, unknown> };
}
