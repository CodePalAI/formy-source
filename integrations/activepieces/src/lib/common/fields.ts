import { Property, type InputPropertyMap } from '@activepieces/pieces-framework';

export type FormyField = {
  id?: string | number;
  value?: string | number;
  name?: string;
  label?: string;
  type?: string;
  required?: boolean;
  hidden?: boolean;
};

const excludedTypes = new Set(['repeater', 'matrix', 'computed', 'files', 'signature', 'payment', 'password', 'barcode', 'qrcode']);
const numberTypes = new Set(['number', 'rating', 'scale', 'slider']);
const booleanTypes = new Set(['checkbox', 'toggle_switch']);

export function fieldId(field: FormyField): string {
  return String(field.id ?? field.value ?? '');
}

export function isPrefillableField(field: FormyField): boolean {
  const type = field.type ?? '';
  return Boolean(fieldId(field)) && !excludedTypes.has(type) && !type.startsWith('nf-');
}

export function propertyForField(field: FormyField) {
  const displayName = field.name || field.label || fieldId(field);
  if (numberTypes.has(field.type ?? '')) {
    return Property.Number({ displayName, required: false });
  }
  if (booleanTypes.has(field.type ?? '')) {
    return Property.Checkbox({ displayName, required: false });
  }
  if (field.type === 'multi_select') {
    return Property.Array({ displayName, required: false });
  }
  return Property.ShortText({ displayName, required: false });
}

export function fieldsToDynamicProperties(fields: FormyField[]): InputPropertyMap {
  return fields.filter(isPrefillableField).reduce<InputPropertyMap>((properties, field) => {
    properties[fieldId(field)] = propertyForField(field);
    return properties;
  }, {});
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function arrayItemValue(value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, 'value')) {
    return (value as { value: unknown }).value;
  }
  return value;
}

function coerceByFieldType(value: unknown, field: FormyField | undefined): unknown {
  const type = field?.type ?? '';
  if (numberTypes.has(type) && typeof value === 'string') {
    const trimmed = value.trim();
    const numberValue = Number(trimmed);
    return trimmed !== '' && Number.isFinite(numberValue) ? numberValue : value;
  }
  if (booleanTypes.has(type) && typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
  }
  return value;
}

export function dropAndCoerceAnswers(values: Record<string, unknown> | undefined, fields: FormyField[] = []): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const fieldsById = new Map(fields.map((field) => [fieldId(field), field]));
  for (const [key, value] of Object.entries(values ?? {})) {
    if (isEmptyValue(value)) {
      continue;
    }
    const field = fieldsById.get(key);
    if (Array.isArray(value)) {
      const arrayValue = value
        .map(arrayItemValue)
        .filter((item) => !isEmptyValue(item))
        .map((item) => String(item));
      if (arrayValue.length > 0) {
        data[key] = arrayValue;
      }
      continue;
    }
    data[key] = coerceByFieldType(value, field);
  }
  return data;
}
