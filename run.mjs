// Development commands for PaySignal. Run with no arguments for the list.
//
// A failing command stops the run and exits with its code.

import { join } from 'node:path';
import { exec, main, run } from './scripts/run-lib.mjs';

const USAGE = `Usage: node run.mjs <target> <command>

  dotnet build|test|restore|clean
  dotnet pack         Release package into repos/paysignal-dotnet/nupkg
  ui install|build|typecheck
  ui test             the logic, in Vitest
  ui components       the elements, in Chromium (npx playwright install chromium, once)
  spec lint           repos/paysignal-spec/openapi.yaml, with the rules in its redocly.yaml
  all build
  all test            what CI runs: dotnet test, ui typecheck, test and components, spec lint

A failing command stops the run and exits with its code.`;

const ROOT = import.meta.dirname;
const REPOS = join(ROOT, 'repos');
const DOTNET = join(REPOS, 'paysignal-dotnet');
const SOLUTION = join(DOTNET, 'PaySignal.sln');
const PACK_PROJECT = join(DOTNET, 'src', 'PaySignal', 'PaySignal.csproj');
const PACK_OUTPUT = join(DOTNET, 'nupkg');
const UI = join(REPOS, 'paysignal-ui');
const SPEC = join(REPOS, 'paysignal-spec');

// Pinned, so a new Redocly release cannot change what passes.
const REDOCLY = '@redocly/cli@2.54.3';

const dotnet = verb => () => exec('dotnet', [verb, SOLUTION]);
const pack = () => exec('dotnet', ['pack', PACK_PROJECT, '-c', 'Release', '-o', PACK_OUTPUT]);

// npm and npx are .cmd files on Windows, so they go through the shell.
const ui = command => () => run(command, { cwd: UI });

// Redocly reads redocly.yaml from the working directory.
const specLint = () => run(`npx --yes ${REDOCLY} lint openapi.yaml`, { cwd: SPEC });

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
        },
    },
});
