// Checks every outcome recorded under spec/fixtures against the spec's own schemas: each signal a webhook case
// raises (a `.signal.json` other than "ignored") is a Signal, and each purchase a read returns (a `.lookup.json`'s
// `purchased`, unless null) is a Purchased. The signal schemas are closed, so a fixture can't carry a field the
// spec doesn't name, a misspelled one included.
//
//   node scripts/check-fixture-signals.mjs
//
// Needs the packages in package.json: run.mjs installs them first when they are missing.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

const ROOT = join(import.meta.dirname, '..');
const SPEC = join(ROOT, 'spec', 'openapi.yaml');
const FIXTURES = join(ROOT, 'spec', 'fixtures');

const IGNORED = 'ignored';
const SCHEMAS_ID = 'openapi.yaml';

/** The spec's component schemas as one JSON Schema document, with its refs pointing into it. */
function schemaDocument()
{
    const spec = parse(readFileSync(SPEC, 'utf8'));
    return { $id: SCHEMAS_ID, $defs: pointRefsAtDefs(spec.components.schemas) };
}

// OpenAPI keeps its schemas under #/components/schemas; a JSON Schema document keeps them under #/$defs.
function pointRefsAtDefs(node)
{
    if (Array.isArray(node)) return node.map(pointRefsAtDefs);
    if (node === null || typeof node !== 'object') return node;
    return Object.fromEntries(Object.entries(node).map(([key, value]) =>
        key === '$ref' && typeof value === 'string'
            ? [key, value.replace('#/components/schemas/', '#/$defs/')]
            : [key, pointRefsAtDefs(value)]));
}

/** A validator for each signal the spec names, by name, from the discriminator of its `Signal`. */
function validators()
{
    const document = schemaDocument();
    const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true });
    addFormats(ajv);
    // OpenAPI's own keyword. It only names the property the oneOf already tells its schemas apart by.
    ajv.addKeyword('discriminator');
    ajv.addSchema(document);
    return new Map(Object.keys(document.$defs.Signal.discriminator.mapping)
        .map(name => [name, ajv.getSchema(`${SCHEMAS_ID}#/$defs/${name}`)]));
}

/** Every file under a folder whose name ends with the suffix, as a path relative to it. */
function filesEndingWith(folder, suffix)
{
    return readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith(suffix))
        .map(entry => relative(folder, join(entry.parentPath, entry.name)))
        .sort();
}

/**
 * What is wrong with one recorded signal, as lines, or none. It is checked against the schema its `signal` names,
 * so the lines are about that signal rather than about every one it isn't.
 */
function problems(validators, value, allowed)
{
    const name = value?.signal;
    if (!allowed.includes(name)) return [`signal is ${JSON.stringify(name)}, not one of ${allowed.join(', ')}`];

    const validate = validators.get(name);
    if (validate(value)) return [];
    return validate.errors.map(error =>
    {
        const property = error.params?.unevaluatedProperty ?? error.params?.additionalProperty;
        return `${error.instancePath || 'the signal'} ${error.message}${property ? `: ${property}` : ''} (${name})`;
    });
}

function main()
{
    const signals = validators();
    const names = [...signals.keys()];
    const failures = [];
    let checked = 0;

    for (const file of filesEndingWith(FIXTURES, '.signal.json'))
    {
        const outcome = JSON.parse(readFileSync(join(FIXTURES, file), 'utf8'));
        if (outcome === IGNORED) continue;
        checked++;
        failures.push(...problems(signals, outcome, names).map(line => `${file}: ${line}`));
    }

    for (const file of filesEndingWith(FIXTURES, '.lookup.json'))
    {
        const { purchased } = JSON.parse(readFileSync(join(FIXTURES, file), 'utf8'));
        if (purchased === null) continue;
        checked++;
        failures.push(...problems(signals, purchased, ['Purchased']).map(line => `${file} purchased: ${line}`));
    }

    if (failures.length)
    {
        console.error(`These fixture outcomes don't match spec/openapi.yaml:\n${failures.map(line => `  ${line}`).join('\n')}`);
        process.exitCode = 1;
        return;
    }
    console.log(`Every signal recorded in spec/fixtures matches spec/openapi.yaml (${checked} signals).`);
}

main();
