'use strict';

const { listFormFields } = require('./fields');

/**
 * The action's answer fields: one per field of the chosen form that can carry
 * a mapped value onto the document, and the `data` Formy expects from them.
 */

const ANSWER_PREFIX = 'answer__';

// Field types that cannot carry a mapped value onto the document: a list of
// group entries, a grid, a calculation, an upload, a signature, a payment, a
// password, and scanner blocks.
const NOT_PREFILLABLE = new Set([
  'repeater',
  'matrix',
  'computed',
  'files',
  'signature',
  'payment',
  'password',
  'barcode',
  'qrcode',
]);

const NUMBER_TYPES = new Set(['number', 'rating', 'scale', 'slider']);
const BOOLEAN_TYPES = new Set(['checkbox', 'toggle_switch']);

const toAnswerField = (field) => {
  const base = {
    key: `${ANSWER_PREFIX}${field.id}`,
    // The form's own field name: the data of the user's form, so it stays in
    // the form's language.
    label: field.name || field.id,
    required: false,
    meta: { formyType: String(field.type || '') },
  };

  if (field.hidden) {
    base.helpText = 'Hidden in the form: the signer does not see this field.';
  }

  if (NUMBER_TYPES.has(field.type)) {
    return { ...base, type: 'number' };
  }

  if (BOOLEAN_TYPES.has(field.type)) {
    return { ...base, type: 'boolean' };
  }

  if (field.type === 'multi_select') {
    return { ...base, type: 'string', list: true };
  }

  if (field.type === 'date') {
    return { ...base, type: 'string', helpText: 'A date, as YYYY-MM-DD.' };
  }

  return { ...base, type: 'string' };
};

const answerFields = async (z, bundle) => {
  if (!bundle.inputData.form_id) {
    return [];
  }

  const fields = await listFormFields(z, bundle.inputData.form_id);
  const prefillable = fields.filter(
    (field) => field && field.id && !NOT_PREFILLABLE.has(field.type),
  );

  if (prefillable.length === 0) {
    return [];
  }

  return [
    {
      key: 'answers_note',
      type: 'copy',
      helpText:
        'The fields below come from the form. A value you map is filled in on the document and the signer cannot change it. Leave a field empty for the signer to answer.',
    },
    ...prefillable.map(toAnswerField),
  ];
};

const isEmpty = (value) =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && value.length === 0);

const coerce = (value, formyType) => {
  if (BOOLEAN_TYPES.has(formyType) && typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (['true', 'yes', '1', 'on'].includes(text)) {
      return true;
    }
    if (['false', 'no', '0', 'off'].includes(text)) {
      return false;
    }
  }

  if (NUMBER_TYPES.has(formyType) && typeof value === 'string') {
    const number = Number(value.trim());
    if (value.trim() !== '' && Number.isFinite(number)) {
      return number;
    }
  }

  return value;
};

/**
 * The `data` Formy expects: answers keyed by field id, empty ones left out so
 * the signer can still answer them.
 */
const collectAnswers = (bundle) => {
  const fieldMeta = (bundle.meta && bundle.meta.inputFields) || {};

  return Object.entries(bundle.inputData || {}).reduce((answers, [key, value]) => {
    if (!key.startsWith(ANSWER_PREFIX) || isEmpty(value)) {
      return answers;
    }

    const formyType = fieldMeta[key] && fieldMeta[key].formyType;

    return { ...answers, [key.slice(ANSWER_PREFIX.length)]: coerce(value, formyType) };
  }, {});
};

module.exports = { ANSWER_PREFIX, NOT_PREFILLABLE, answerFields, coerce, collectAnswers, toAnswerField };
