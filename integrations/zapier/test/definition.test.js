'use strict';

/* globals describe, expect, it */

const schemaTools = require('zapier-platform-core/src/tools/schema');
const core = require('zapier-platform-core');

const packageJson = require('../package.json');
const { App, HEBREW } = require('./helpers');

// Zapier's own validation, as `zapier-platform validate` and `push` run it,
// without the style checks that need Zapier's servers.
const errorsOf = (app) => schemaTools.validateApp(schemaTools.compileApp(app));

const MINOR_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

const isTitleCase = (label) =>
  label.split(' ').every((word, index) => {
    if (index > 0 && MINOR_WORDS.has(word)) {
      return true;
    }

    return word[0] === word[0].toUpperCase();
  });

// Sentence case: a capital first letter, then lower case except acronyms.
const isSentenceCase = (label) =>
  label[0] === label[0].toUpperCase() &&
  label
    .split(' ')
    .slice(1)
    .every((word) => word === word.toLowerCase() || word === word.toUpperCase());

const operations = () => [
  ...Object.values(App.triggers).map((op) => ({ kind: 'trigger', op })),
  ...Object.values(App.searches).map((op) => ({ kind: 'search', op })),
  ...Object.values(App.creates).map((op) => ({ kind: 'create', op })),
];

const staticFields = (fields) => (fields || []).filter((field) => typeof field !== 'function');

// Every string the app itself defines, to check what users and Zapier's
// reviewers will read.
const strings = (value, found = []) => {
  if (typeof value === 'string') {
    found.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => strings(item, found));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => strings(item, found));
  }

  return found;
};

describe('app definition', () => {
  it("passes Zapier's schema validation", () => {
    expect(errorsOf(App)).toEqual([]);
  });

  it('pins the platform version it is built on, at the version Zapier reports as current', () => {
    expect(App.version).toBe(packageJson.version);
    expect(App.platformVersion).toBe(core.version);
    expect(packageJson.dependencies['zapier-platform-core']).toBe(core.version);
  });

  it('names every visible operation the way Zapier publishes them', () => {
    for (const { kind, op } of operations()) {
      if (op.display.hidden) {
        continue;
      }

      expect(isTitleCase(op.display.label)).toBe(true);
      expect(op.display.description.endsWith('.')).toBe(true);
      expect(op.display.description).not.toMatch(/formy|zapier/i);
      expect(op.noun).toMatch(/^[A-Z][a-z]+$/);

      if (kind === 'trigger') {
        expect(op.display.description.startsWith('Triggers when ')).toBe(true);
      } else if (kind === 'search') {
        expect(op.display.description.startsWith('Finds ')).toBe(true);
      } else {
        expect(op.display.description).toMatch(/^[A-Z][a-z]+s /);
      }
    }
  });

  it('describes hidden triggers in the trigger form too', () => {
    for (const { kind, op } of operations()) {
      if (kind === 'trigger') {
        expect(op.display.description.startsWith('Triggers when ')).toBe(true);
      }
    }
  });

  it('labels input fields in sentence case, never asks for an ID, and only for data', () => {
    for (const { op } of operations()) {
      for (const field of staticFields(op.operation.inputFields)) {
        expect(isSentenceCase(field.label)).toBe(true);
        expect(field.label).not.toMatch(/\bID$/);
        expect(field.key).not.toMatch(/key|token|secret|password/i);

        if (field.key.endsWith('_id')) {
          expect(field.dynamic).toBeTruthy();
        }
      }
    }
  });

  it('keeps static samples consistent with the output fields', () => {
    for (const { op } of operations()) {
      const sample = op.operation.sample;
      const outputs = staticFields(op.operation.outputFields);

      expect(sample).toBeTruthy();
      expect(sample.id).toBeDefined();

      for (const field of outputs) {
        if (field.required) {
          expect(sample).toHaveProperty(field.key);
        }

        if (field.type === 'integer' && sample[field.key] !== undefined) {
          expect(Number.isInteger(sample[field.key])).toBe(true);
        }
      }
    }
  });

  it('writes everything the user reads in English, with HTTPS links only', () => {
    const definition = { ...App };
    delete definition.version;
    delete definition.platformVersion;

    for (const text of strings(definition)) {
      expect(text).not.toMatch(HEBREW);

      for (const url of text.match(/https?:\/\/[^\s)"]+/g) || []) {
        expect(url.startsWith('https://')).toBe(true);
      }
    }
  });

  it('gives the REST hook trigger everything a public app needs', () => {
    const { operation } = App.triggers.new_form_submission;

    expect(operation.type).toBe('hook');
    expect(typeof operation.performSubscribe).toBe('function');
    expect(typeof operation.performUnsubscribe).toBe('function');
    expect(typeof operation.perform).toBe('function');
    // Check D006: the polling fallback the Zap editor samples from.
    expect(typeof operation.performList).toBe('function');
  });

  it('lets the action find its form by title', () => {
    const formField = staticFields(App.creates.send_document_for_signature.operation.inputFields).find(
      (field) => field.key === 'form_id',
    );

    expect(formField.search).toBe('find_form.id');
    expect(App.searches[formField.search.split('.')[0]]).toBeDefined();
  });
});
