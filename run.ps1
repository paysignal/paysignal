# Usage: .\run <target> <command>
#   .\run dotnet build
#   .\run dotnet test
#   .\run dotnet restore
#   .\run dotnet clean
#   .\run dotnet pack     - Release package into src\sdk\paysignal-dotnet\nupkg
#   .\run ui install
#   .\run ui build
#   .\run ui test         - the logic, in Vitest
#   .\run ui components   - the elements, in Chromium (npx playwright install chromium, once)
#   .\run ui typecheck
#   .\run spec lint       - spec\openapi.yaml, with the rules in spec\redocly.yaml
#   .\run all build
#   .\run all test        - what CI runs: dotnet test, ui typecheck, test and components, spec lint
#
# A failing command stops the run and exits with its code.

param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('dotnet', 'ui', 'spec', 'all')]
    [string] $Target,

    [Parameter(Mandatory, Position = 1)]
    [string] $Command
)

$root = $PSScriptRoot

# Pinned, so a new Redocly release cannot change what passes.
$redocly = '@redocly/cli@2.54.3'

function Write-Banner([string] $target, [string] $command, [switch] $ExtraLine) {
    Write-Host ""
    Write-Host "-----"
    Write-Host ">>> $target $command"
    if ($ExtraLine) { Write-Host "" }
}

# Windows PowerShell does not stop when a native command fails, so each result is checked here.
function Exit-OnFailure {
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

switch ($Target) {
    'dotnet' {
        Write-Banner dotnet $Command -ExtraLine
        $dotnetDir = Join-Path $root 'src\sdk\paysignal-dotnet'
        $sln = Join-Path $dotnetDir 'PaySignal.sln'
        switch ($Command) {
            'build'   { dotnet build   $sln }
            'test'    { dotnet test    $sln }
            'restore' { dotnet restore $sln }
            'clean'   { dotnet clean   $sln }
            'pack'    { dotnet pack (Join-Path $dotnetDir 'src\PaySignal\PaySignal.csproj') -c Release -o (Join-Path $dotnetDir 'nupkg') }
            default   { Write-Error "Unknown dotnet command: $Command" ; exit 1 }
        }
        Exit-OnFailure
    }
    'ui' {
        Write-Banner ui $Command
        Push-Location (Join-Path $root 'src\sdk\paysignal-ui')
        try {
            switch ($Command) {
                'install'    { npm install }
                'build'      { npm run build }
                'test'       { npm test }
                'components' { npm run test:components }
                'typecheck'  { npm run typecheck }
                default      { Write-Error "Unknown ui command: $Command" ; exit 1 }
            }
            Exit-OnFailure
        } finally {
            Pop-Location
        }
    }
    'spec' {
        Write-Banner spec $Command
        # Redocly reads redocly.yaml from the working directory.
        Push-Location (Join-Path $root 'spec')
        try {
            switch ($Command) {
                'lint'  { npx --yes $redocly lint openapi.yaml }
                default { Write-Error "Unknown spec command: $Command" ; exit 1 }
            }
            Exit-OnFailure
        } finally {
            Pop-Location
        }
    }
    'all' {
        switch ($Command) {
            'build' {
                & $PSCommandPath dotnet build ; Exit-OnFailure
                & $PSCommandPath ui build     ; Exit-OnFailure
            }
            'test' {
                & $PSCommandPath dotnet test     ; Exit-OnFailure
                & $PSCommandPath ui typecheck    ; Exit-OnFailure
                & $PSCommandPath ui test         ; Exit-OnFailure
                & $PSCommandPath ui components   ; Exit-OnFailure
                & $PSCommandPath spec lint       ; Exit-OnFailure
            }
            default { Write-Error "Unknown all command: $Command" ; exit 1 }
        }
    }
}
