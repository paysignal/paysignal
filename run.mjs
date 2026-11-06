// Development commands for PaySignal. Run with no arguments for the list.
//
// A failing command stops the run and exits with its code.

import { cpSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { exec, main, run, RunError } from './scripts/run-lib.mjs';

const USAGE = `Usage: node run.mjs <target> <command>

  dotnet build|test|restore|clean
  dotnet pack         Release package into repos/paysignal-dotnet/nupkg
  dotnet fixtures     copy spec/fixtures into repos/paysignal-dotnet/test/fixtures, the frozen copy its tests read
  ui install|build|typecheck
  ui test             the logic, in Vitest
  ui components       the elements, in Chromium (npx playwright install chromium, once)
  spec lint           spec/openapi.yaml, with the rules in spec/redocly.yaml
  spec fixtures       spec/fixtures holds nothing that points at a person, and the .NET copy matches it
  all build
  all test            what CI runs: dotnet test, ui typecheck, test and components, spec lint and fixtures

A failing command stops the run and exits with its code.`;

const ROOT = import.meta.dirname;
const REPOS = join(ROOT, 'repos');
const DOTNET = join(REPOS, 'paysignal-dotnet');
const SOLUTION = join(DOTNET, 'PaySignal.sln');
const PACK_PROJECT = join(DOTNET, 'src', 'PaySignal', 'PaySignal.csproj');
const PACK_OUTPUT = join(DOTNET, 'nupkg');
const UI = join(REPOS, 'paysignal-ui');
const SPEC = join(ROOT, 'spec');
const FIXTURES = join(SPEC, 'fixtures');
const DOTNET_FIXTURES = join(DOTNET, 'test', 'fixtures');

// Pinned, so a new Redocly release cannot change what passes.
const REDOCLY = '@redocly/cli@2.54.3';

const dotnet = verb => () => exec('dotnet', [verb, SOLUTION]);
const pack = () => exec('dotnet', ['pack', PACK_PROJECT, '-c', 'Release', '-o', PACK_OUTPUT]);

// npm and npx are .cmd files on Windows, so they go through the shell.
const ui = command => () => run(command, { cwd: UI });

// Redocly reads redocly.yaml from the working directory.
const specLint = () => run(`npx --yes ${REDOCLY} lint openapi.yaml`, { cwd: SPEC });

// The .NET tests read a frozen copy, so the SDK's CI needs no access to this repo. Replaced whole, so a
// fixture removed here goes from the copy too.
const copyFixtures = () =>
{
    rmSync(DOTNET_FIXTURES, { recursive: true, force: true });
    cpSync(FIXTURES, DOTNET_FIXTURES, { recursive: true });
    console.log(`Copied ${relative(ROOT, FIXTURES)} -> ${relative(ROOT, DOTNET_FIXTURES)}; commit the copy in paysignal-dotnet.`);
};

const filesUnder = folder => readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(folder, join(entry.parentPath, entry.name)))
    .sort();

const checkFixtures = () =>
{
    exec('node', [join(ROOT, 'scripts', 'scrub-fixtures.mjs'), '--check']);

    if (!existsSync(DOTNET)) return;
    const ours = filesUnder(FIXTURES);
    const theirs = existsSync(DOTNET_FIXTURES) ? filesUnder(DOTNET_FIXTURES) : [];
    const differ = [...new Set([...ours, ...theirs])].filter(file =>
        !ours.includes(file) || !theirs.includes(file)
        || !readFileSync(join(FIXTURES, file)).equals(readFileSync(join(DOTNET_FIXTURES, file))));
    if (differ.length)
        throw new RunError(`paysignal-dotnet's copy of the fixtures differs from spec/fixtures (${differ.join(', ')}). `
            + 'Run node run.mjs dotnet fixtures and commit the copy there.', 1);
    console.log(`paysignal-dotnet's copy matches spec/fixtures (${ours.length} files).`);
};

const uiBuild = ui('npm run build');
const uiTypecheck = ui('npm run typecheck');
const uiTest = ui('npm test');
const uiComponents = ui('npm run test:components');

await main(USAGE, {
    dotnet: {
        build: dotnet('build'),
        test: dotnet('test'),
        restore: dotnet('restore'),
        clean: dotnet('clean'),
        pack,
        fixtures: copyFixtures,
    },
    ui: {
        install: ui('npm install'),
        build: uiBuild,
        test: uiTest,
        components: uiComponents,
        typecheck: uiTypecheck,
    },
    spec: {
        lint: specLint,
        fixtures: checkFixtures,
    },
    all: {
        build: () =>
        {
            dotnet('build')();
            uiBuild();
        },
        test: () =>
        {
            dotnet('test')();
            uiTypecheck();
            uiTest();
            uiComponents();
            specLint();
            checkFixtures();
        },
    },
});
