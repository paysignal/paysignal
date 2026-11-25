// Scrubs raw provider payloads into the fixtures under spec/fixtures/, and checks that no fixture still holds
// anything that points at a person. Built-in modules only.
//
//   node scripts/scrub-fixtures.mjs paddle <raw folder>   scrub every .json under the folder into spec/fixtures/paddle/,
//                                                         at the same relative path, then check the result
//   node scripts/scrub-fixtures.mjs stripe <raw folder>   the same, into spec/fixtures/stripe/
//   node scripts/scrub-fixtures.mjs --check               check every fixture under spec/fixtures/
//
// A raw file is one payload: a webhook body as the provider delivered it, or an API reply. Each value that points
// at a person is replaced by a made-up one derived from it, so the same real id gets the same made-up id in every
// fixture and the payloads still agree with each other. Ids of the payment itself (transactions, subscriptions,
// events, adjustments) are kept: they name nobody, and they tie a fixture to the sandbox run that made it.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const FIXTURES = join(ROOT, 'spec', 'fixtures');

// Every made-up value carries one of these, so a reader, and --check, can tell it from a real one.
const MARK = 'scrub';
const MADE_UP_UUID = '00000000-0000-4000-8000-';

// Paddle: the fields that point at a person, by key, wherever they appear in a payload.
const PADDLE = {
    // Paddle ids of the buyer and their saved payment details: prefix, then 26 characters.
    paddleIds: ['customer_id', 'address_id', 'business_id', 'payment_method_id'],
    // The payment processor's own ids for the saved card and the attempt to charge it.
    uuids: ['stored_payment_method_id', 'payment_attempt_id'],
    // What the buyer typed or the card says.
    fixedValues: {
        cardholder_name: 'scrubbed',
        last4: '0000',
        expiry_month: 12,
        expiry_year: 2030,
        email: `buyer@example.com`,
        first_line: 'scrubbed',
        second_line: null,
        city: 'scrubbed',
        postal_code: '00000',
        region: null,
    },
    // custom_data is the app's. PaySignal's subject is the app's id for the buyer; an id-shaped value beside it
    // is the app's id for something of the buyer's. Words such as the item are kept.
    customDataKey: 'custom_data',
    subjectKey: 'subject',
};

// Stripe: the same, by key. Stripe names the buyer's things alike in every object, so a key means one thing
// wherever it appears, except `name` and `value`, which are a person's only inside the objects that describe one
// or hold their tax ids.
const STRIPE = {
    // Stripe ids of the buyer and their saved payment details: prefix, underscore, then letters and digits.
    stripeIds: ['customer', 'payment_method', 'default_payment_method', 'mandate'],
    // The card's or bank account's own fingerprint, which follows it from one payment to the next.
    fingerprints: ['fingerprint'],
    // The card networks' numbers for a charge or a refund: long runs of digits that name the card's payment.
    networkNumbers: ['network_transaction_id', 'reference'],
    fixedValues: {
        email: 'buyer@example.com',
        customer_email: 'buyer@example.com',
        receipt_email: 'buyer@example.com',
        customer_email_address: 'buyer@example.com',
        customer_name: 'scrubbed',
        business_name: 'scrubbed',
        individual_name: 'scrubbed',
        tax_id: 'scrubbed',
        // A tax id's verification: the name and address the tax authority holds for the number.
        verified_name: 'scrubbed',
        verified_address: 'scrubbed',
        billing_address: 'scrubbed',
        shipping_address: 'scrubbed',
        customer_purchase_ip: null,
        ip_address: null,
        phone: null,
        customer_phone: null,
        last4: '0000',
        exp_month: 12,
        exp_year: 2030,
        line1: 'scrubbed',
        line2: null,
        city: 'scrubbed',
        postal_code: '00000',
        state: null,
        // A legacy Card's own address.
        address_line1: 'scrubbed',
        address_line2: null,
        address_city: 'scrubbed',
        address_state: null,
        address_zip: '00000',
        // A legacy bank account's holder, and what a legacy Source holds of the buyer's: the owner as verified, a
        // debit's mandate, the account a credit transfer is paid into or refunded to, and Klarna's names.
        account_holder_name: 'scrubbed',
        verified_email: 'buyer@example.com',
        verified_phone: null,
        mandate_reference: 'scrubbed',
        account_number: 'scrubbed',
        iban: 'scrubbed',
        refund_account_number: 'scrubbed',
        refund_iban: 'scrubbed',
        refund_account_holder_name: 'scrubbed',
        refund_account_holder_address_line1: 'scrubbed',
        refund_account_holder_address_line2: null,
        refund_account_holder_address_city: 'scrubbed',
        refund_account_holder_address_postal_code: '00000',
        refund_account_holder_address_state: null,
        first_name: 'scrubbed',
        last_name: 'scrubbed',
        shipping_first_name: 'scrubbed',
        shipping_last_name: 'scrubbed',
        client_secret: 'scrubbed',
    },
    // The objects whose `name` is a person's, and the buyer's tax ids, whose `value` is the number.
    personObjects: ['billing_details', 'customer_details', 'shipping', 'shipping_details', 'customer_shipping', 'owner', 'tax_ids', 'customer_tax_ids'],
    // Objects that are the buyer's wherever they sit, by their `object`: a Customer, a tax id, and the legacy
    // payment sources a Customer's `sources` list holds (a Card, a bank account and a Source). Everything inside
    // one is the buyer's too: its own id, and the `name` and `value` of any object nested in it, such as a
    // Source's card.
    personTypes: ['customer', 'tax_id', 'card', 'bank_account', 'source'],
    personFields: ['name', 'value'],
    // metadata is the app's, like Paddle's custom_data, and client_reference_id is the subject PaySignal sends.
    customDataKey: 'metadata',
    subjectKeys: ['subject', 'client_reference_id'],
};

const NETWORK_NUMBER = /^\d{8,}$/;
// The id of a buyer's saved card, bank account or Source, or of a tax id, under whatever key holds it, such as a
// 3D Secure Source's `card`.
const SAVED_DETAIL_ID = /^(card|ba|src|txi)_1[A-Za-z0-9]{8,}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_ID = /^[0-9a-f]{24,}$/i;
const URL = /^https?:\/\//i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T/;
const ALLOWED_HOSTS = new Set(['example.com', 'checkout.example.com']);

class ScrubError extends Error {}

/**
 * Whether `child`, under `key`, describes a person: an object named in personObjects, or a Stripe list inside a
 * person's object, with the items in its `data`. Inside personTypes everything does, which the scrub and the check
 * carry down themselves.
 */
function describesPerson(parent, key, child, inPerson)
{
    return STRIPE.personObjects.includes(key)
        || (inPerson && (child.object === 'list' || (key === 'data' && parent.object === 'list')));
}

/** A made-up value of the same shape as a real one, the same each time for the same real one. */
function madeUp(kind, real)
{
    const hash = createHash('sha256').update(`${kind}:${real}`).digest('hex');
    switch (kind)
    {
        case 'paddle-id':
        {
            const prefix = real.slice(0, real.indexOf('_'));
            return `${prefix}_01${MARK}${hash.slice(0, 19)}`;
        }
        case 'stripe-id':
        {
            const prefix = real.slice(0, real.indexOf('_'));
            return `${prefix}_${MARK}${hash.slice(0, 14)}`;
        }
        case 'fingerprint':
            return `${MARK}${hash.slice(0, 11)}`;
        case 'network-number':
            return `${MARK}-${hash.slice(0, 12)}`;
        case 'uuid':
            return `${MADE_UP_UUID}${hash.slice(0, 12)}`;
        case 'subject':
            return `${MARK}-subject-${hash.slice(0, 12)}`;
        default:
            return `${MARK}-${hash.slice(0, 12)}`;
    }
}

/** The URL a fixture keeps in place of a real one: a checkout link keeps its transaction, anything else goes. */
function madeUpUrl(real)
{
    const transaction = new globalThis.URL(real).searchParams.get('_ptxn');
    return transaction ? `https://checkout.example.com/?_ptxn=${transaction}` : 'https://example.com/scrubbed';
}

/**
 * Scrubs one payload in place.
 * @param {unknown} node
 * @param {Map<string, string>} replaced real value -> made-up value, shared by every payload in the run
 */
function scrubPaddle(node, replaced, inCustomData = false)
{
    if (Array.isArray(node))
    {
        node.forEach(item => scrubPaddle(item, replaced, inCustomData));
        return;
    }
    if (node === null || typeof node !== 'object') return;

    for (const [key, value] of Object.entries(node))
    {
        if (value !== null && typeof value === 'object')
        {
            scrubPaddle(value, replaced, inCustomData || key === PADDLE.customDataKey);
            continue;
        }
        if (key in PADDLE.fixedValues && value !== null)
        {
            node[key] = PADDLE.fixedValues[key];
            continue;
        }
        if (typeof value !== 'string' || value === '') continue;

        let kind = null;
        if (PADDLE.paddleIds.includes(key)) kind = 'paddle-id';
        else if (PADDLE.uuids.includes(key)) kind = 'uuid';
        else if (inCustomData && key === PADDLE.subjectKey) kind = 'subject';
        else if (inCustomData && UUID.test(value)) kind = 'uuid';
        else if (inCustomData && HEX_ID.test(value)) kind = 'app-id';

        if (kind)
        {
            const fake = madeUp(kind, value);
            replaced.set(value, fake);
            node[key] = fake;
        }
        else if (URL.test(value))
        {
            node[key] = madeUpUrl(value);
        }
    }
}

/**
 * Scrubs one Stripe payload in place.
 * @param {unknown} node
 * @param {Map<string, string>} replaced real value -> made-up value, shared by every payload in the run
 * @param {boolean} inCustomData inside the app's metadata
 * @param {boolean} inPerson inside an object that describes a person, whose `name` and `value` are theirs
 * @param {boolean} inPersonType anywhere inside one of personTypes
 */
function scrubStripe(node, replaced, inCustomData = false, inPerson = false, inPersonType = false)
{
    if (Array.isArray(node))
    {
        node.forEach(item => scrubStripe(item, replaced, inCustomData, inPerson, inPersonType));
        return;
    }
    if (node === null || typeof node !== 'object') return;
    if (STRIPE.personTypes.includes(node.object)) inPersonType = true;
    if (inPersonType) inPerson = true;

    for (const [key, value] of Object.entries(node))
    {
        if (value !== null && typeof value === 'object')
        {
            scrubStripe(value, replaced, inCustomData || key === STRIPE.customDataKey, describesPerson(node, key, value, inPerson), inPersonType);
            continue;
        }
        if (key in STRIPE.fixedValues && value !== null)
        {
            node[key] = STRIPE.fixedValues[key];
            continue;
        }
        if (inPerson && STRIPE.personFields.includes(key) && value !== null)
        {
            node[key] = 'scrubbed';
            continue;
        }
        if (typeof value !== 'string' || value === '') continue;

        let kind = null;
        if ((STRIPE.stripeIds.includes(key) || (key === 'id' && STRIPE.personTypes.includes(node.object))) && value.includes('_'))
            kind = 'stripe-id';
        else if (SAVED_DETAIL_ID.test(value)) kind = 'stripe-id';
        else if (STRIPE.fingerprints.includes(key)) kind = 'fingerprint';
        else if (STRIPE.networkNumbers.includes(key) && NETWORK_NUMBER.test(value)) kind = 'network-number';
        else if (STRIPE.subjectKeys.includes(key) && (inCustomData || key === 'client_reference_id')) kind = 'subject';
        else if (inCustomData && UUID.test(value)) kind = 'uuid';
        else if (inCustomData && HEX_ID.test(value)) kind = 'app-id';

        if (kind)
        {
            const fake = madeUp(kind, value);
            replaced.set(value, fake);
            node[key] = fake;
        }
        else if (URL.test(value))
        {
            node[key] = madeUpUrl(value);
        }
    }
}

/** Replaces any real value that is left inside another string, such as an id in a URL or a message. */
function replaceLeftovers(text, replaced)
{
    for (const [real, fake] of replaced) text = text.split(real).join(fake);
    return text;
}

function jsonFiles(folder)
{
    return readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
        .map(entry => join(entry.parentPath, entry.name))
        .sort();
}

/**
 * What in a fixture still looks like it points at a person.
 * @returns {string[]} one line per finding, empty when the fixture is clean
 */
function findingsIn(file)
{
    const findings = [];
    const text = readFileSync(file, 'utf8');

    // A fixture is one provider's, named by its folder, and only that provider's rules apply to it: a key one
    // provider uses for the buyer can mean something else to another.
    const stripe = relative(FIXTURES, file).split(/[\\/]/)[0] === 'stripe';
    const fixedValues = stripe ? STRIPE.fixedValues : PADDLE.fixedValues;
    const personIdKeys = stripe ? [...STRIPE.stripeIds, ...STRIPE.fingerprints, 'client_reference_id'] : [...PADDLE.paddleIds, ...PADDLE.uuids];

    const visit = (node, path, inCustomData, inPerson, inPersonType) =>
    {
        if (Array.isArray(node))
        {
            node.forEach((item, i) => visit(item, `${path}[${i}]`, inCustomData, inPerson, inPersonType));
            return;
        }
        if (node === null || typeof node !== 'object') return;
        if (stripe && STRIPE.personTypes.includes(node.object)) inPersonType = true;
        if (inPersonType) inPerson = true;

        for (const [key, value] of Object.entries(node))
        {
            const at = `${path}.${key}`;
            if (value !== null && typeof value === 'object')
            {
                // A signal's appData is the custom_data or metadata it came from.
                visit(value, at, inCustomData || key === PADDLE.customDataKey || key === STRIPE.customDataKey || key === 'appData',
                    stripe && describesPerson(node, key, value, inPerson), inPersonType);
                continue;
            }
            if (key in fixedValues && value !== null && value !== fixedValues[key])
                findings.push(`${at} is not scrubbed`);
            if (inPerson && STRIPE.personFields.includes(key) && value !== null && value !== 'scrubbed')
                findings.push(`${at} is not scrubbed`);
            if (typeof value !== 'string') continue;

            const madeUpValue = value.includes(`_01${MARK}`) || value.includes(`_${MARK}`)
                || value.startsWith(MARK) || value.startsWith(MADE_UP_UUID);
            // The subject and customerId keys are a signal's, which repeats the payload's.
            const pointsAtPerson = personIdKeys.includes(key)
                || key === PADDLE.subjectKey || key === 'customerId'
                || (stripe && key === 'id' && STRIPE.personTypes.includes(node.object))
                || (stripe && SAVED_DETAIL_ID.test(value))
                || (inCustomData && (UUID.test(value) || HEX_ID.test(value)));
            if (pointsAtPerson && !madeUpValue) findings.push(`${at} holds a real id`);
            if (value.includes('@') && !value.endsWith('@example.com')) findings.push(`${at} holds an email address`);
            if (!UUID.test(value) && !ISO_TIME.test(value) && /\d{13,19}/.test(value.replace(/[ -]/g, '')))
                findings.push(`${at} holds a long run of digits, possibly a card number`);
            if (URL.test(value) && !ALLOWED_HOSTS.has(new globalThis.URL(value).hostname))
                findings.push(`${at} holds a URL outside example.com`);
        }
    };

    try
    {
        visit(JSON.parse(text), '$', false, false, false);
    }
    catch (error)
    {
        findings.push(`is not JSON: ${error.message}`);
    }
    return findings.map(finding => `${relative(ROOT, file)}: ${finding}`);
}

function check(files)
{
    const findings = files.flatMap(findingsIn);
    for (const finding of findings) console.error(finding);
    if (findings.length)
        throw new ScrubError(`${findings.length} finding(s) in ${files.length} fixture file(s).`);
    console.log(`${files.length} fixture file(s) hold nothing that points at a person.`);
}

function scrub(provider, rawFolder)
{
    const scrubOne = { paddle: scrubPaddle, stripe: scrubStripe }[provider];
    if (!scrubOne) throw new ScrubError(`No scrub rules for provider '${provider}'.`);

    const replaced = new Map();
    const outputs = [];
    const raws = jsonFiles(rawFolder);
    const payloads = raws.map(file => ({ file, json: JSON.parse(readFileSync(file, 'utf8')) }));

    // Every payload first, so a real id seen in one is known when another holds it inside a string.
    for (const { json } of payloads) scrubOne(json, replaced);

    for (const { file, json } of payloads)
    {
        const out = join(FIXTURES, provider, relative(rawFolder, file));
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, `${replaceLeftovers(JSON.stringify(json, null, 4), replaced)}\n`);
        outputs.push(out);
    }

    console.log(`Scrubbed ${outputs.length} payload(s) into ${relative(ROOT, join(FIXTURES, provider))}.`);
    check(outputs);
}

const [first, second] = process.argv.slice(2);
try
{
    if (first === '--check') check(jsonFiles(FIXTURES));
    else if (first && second) scrub(first, second);
    else throw new ScrubError('Usage: node scripts/scrub-fixtures.mjs paddle|stripe <raw folder> | --check');
}
catch (error)
{
    if (!(error instanceof ScrubError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
}
