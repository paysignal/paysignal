// Development commands for PaySignal. Run with no arguments for the list.
//
// A failing command stops the run and exits with its code.

import { cpSync, existsSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { differences, filesIn, sourceCommit, writeStamp } from './scripts/frozen-copy.mjs';
import { exec, main, run, RunError } from './scripts/run-lib.mjs';

const USAGE = `Usage: node run.mjs <target> <command>

  dotnet build|test|restore|clean
  dotnet pack [version]
                      Release packages, PaySignal and PaySignal.DynamoDb, into repos/paysignal-dotnet/nupkg.
                      The version is 0.0.0, a placeholder, unless one is given (0.4.0, 0.4.0-rc.1)
  dotnet fixtures     copy spec/fixtures into repos/paysignal-dotnet/test/fixtures, the frozen copy its tests
                      read, and stamp it
  dotnet admin        build paysignal-ui's admin bundle into repos/paysignal-dotnet/src/PaySignal/Admin/wwwroot,
                      the frozen copy the package serves, and stamp it
  dotnet copies       paysignal-dotnet's two frozen copies match their sources: spec/fixtures, and the admin
                      bundle built from paysignal-ui as it is now
  ui install|build|typecheck
  ui test             the logic, in Vitest
  ui components       the elements, in Chromium (npx playwright install chromium, once)
  spec lint           spec/openapi.yaml, with the rules in spec/redocly.yaml
  spec fixtures       spec/fixtures holds nothing that points at a person, and every signal in it is one
                      spec/openapi.yaml defines (what CI runs, with spec lint)
  all build
  all test            the local everything run: dotnet test, ui typecheck, test and components, spec lint and
                      fixtures, and dotnet copies

A failing command stops the run and exits with its code.`;

const ROOT = import.meta.dirname;
const REPOS = join(ROOT, 'repos');
const DOTNET = join(REPOS, 'paysignal-dotnet');
const SOLUTION = join(DOTNET, 'PaySignal.sln');
const PACK_PROJECTS = [
    join(DOTNET, 'src', 'PaySignal', 'PaySignal.csproj'),
    join(DOTNET, 'src', 'PaySignal.DynamoDb', 'PaySignal.DynamoDb.csproj'),
];
const PACK_OUTPUT = join(DOTNET, 'nupkg');
const UI = join(REPOS, 'paysignal-ui');
const SPEC = join(ROOT, 'spec');
const FIXTURES = join(SPEC, 'fixtures');
const DOTNET_FIXTURES = join(DOTNET, 'test', 'fixtures');

// Pinned, so a new Redocly release cannot change what passes.
const REDOCLY = '@redocly/cli@2.54.3';

const dotnet = verb => () => exec('dotnet', [verb, SOLUTION]);
// The csproj files hold the placeholder 0.0.0 and publish.yml packs with the version of the tag, so a local pack
// takes the version the same way. Both packages get the same number.
const pack = ([version] = []) =>
{
    if (version !== undefined && !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version))
        throw new RunError(`${version} is not a version. Give one such as 0.4.0 or 0.4.0-rc.1.`, 1);
    for (const project of PACK_PROJECTS)
        exec('dotnet', ['pack', project, '-c', 'Release', '-o', PACK_OUTPUT, ...version ? [`-p:Version=${version}`] : []]);
};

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
    writeStamp(DOTNET_FIXTURES, {
        source: 'paysignal/paysignal spec/fixtures, copied by node run.mjs dotnet fixtures',
        commit: sourceCommit(ROOT, ['spec/fixtures']),
    });
    console.log(`Copied ${relative(ROOT, FIXTURES)} -> ${relative(ROOT, DOTNET_FIXTURES)}; commit the copy in paysignal-dotnet.`);
};

// The schema check's validator comes from package.json. Installed on first use, as npx installs Redocly.
const installTools = () =>
{
    if (!existsSync(join(ROOT, 'node_modules', 'ajv'))) run('npm ci', { cwd: ROOT });
};

const checkFixtures = () =>
{
    exec('node', [join(ROOT, 'scripts', 'scrub-fixtures.mjs'), '--check']);
    installTools();
    exec('node', [join(ROOT, 'scripts', 'check-fixture-signals.mjs')]);
};

const compareFixtureCopy = () =>
{
    if (!existsSync(DOTNET_FIXTURES))
        throw new RunError(`${relative(ROOT, DOTNET_FIXTURES)} is missing. Run node run.mjs dotnet fixtures.`, 1);
    const differ = differences(FIXTURES, DOTNET_FIXTURES);
    if (differ.length)
        throw new RunError(`paysignal-dotnet's copy of the fixtures differs from spec/fixtures (${differ.join(', ')}). `
            + 'Run node run.mjs dotnet fixtures and commit the copy there.', 1);
    console.log(`paysignal-dotnet's copy matches spec/fixtures (${filesIn(FIXTURES).length} files).`);
};

// The admin bundle's source is TypeScript, so its copy is compared with a fresh build of it.
const buildAdmin = ui('npm run build:admin');
const compareAdminCopy = ui('npm run build:admin -- --check');

const compareCopies = () =>
{
    compareFixtureCopy();
    compareAdminCopy();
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
        admin: buildAdmin,
        copies: compareCopies,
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
            compareCopies();
        },
    },
});
