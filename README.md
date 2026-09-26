# PaySignal

A payment layer for apps. When a payment happens, your app is told: PaySignal verifies the payment provider's
webhook, turns it into a neutral signal, and calls your handlers. It also makes the calls an app needs to the
provider: start a checkout, open the customer portal, read a transaction, cancel a subscription. **It stores
nothing.** The app records what it wants.

Paddle is supported. Stripe is planned.

---

## Packages

| Package | Repo | Published as | Language |
|---------|------|--------------|----------|
| `paysignal-ui` | `paysignaldev/paysignal-ui` | `@paysignal/ui` (npm) | TypeScript |
| `paysignal-dotnet` | `paysignaldev/paysignal-dotnet` | `PaySignal` (NuGet) | C# / .NET |
| `paysignal-spec` | `paysignaldev/paysignal-spec` | `@paysignal/spec` (npm) | OpenAPI |

None is published yet.

`paysignal-ui` is framework-agnostic. It depends only on two JSON shapes your own endpoints return, not on the
backend language, so any backend that returns them works with it unchanged. `paysignal-spec` defines those shapes, the webhook
route and the signals, and is what a backend in another language is built to. More backend SDKs (PHP, Node,
Python) would be more repos beside `paysignal-dotnet`.

---

## Repositories

| Repo | Purpose |
|------|---------|
| `paysignaldev/paysignal` | This repo: design, and the local layout that ties the SDKs together |
| `paysignaldev/paysignal-ui` | The checkout and manage-billing web components |
| `paysignaldev/paysignal-dotnet` | The .NET package |
| `paysignaldev/paysignal-spec` | The endpoint contract: webhook route, the two JSON shapes, the signals |

## Repository structure

```
paysignal/                      ← this repo
├── spec/                       ← gitignored: a clone of paysignaldev/paysignal-spec
└── src/
    └── sdk/
        ├── paysignal-ui/       ← gitignored: a clone of paysignaldev/paysignal-ui
        └── paysignal-dotnet/   ← gitignored: a clone of paysignaldev/paysignal-dotnet
```

`spec/` and `src/sdk/` are gitignored. The spec and each SDK are independent repos cloned into those folders,
the same layout AuthStack uses. An app that lives beside this folder can reference the SDKs by local path while they change, and by
published package once they are stable.

`run.ps1` builds and tests across the clones from this folder: `.\run all test` is what CI runs, and
`.\run dotnet|ui|spec <command>` does one part. The command list is at the top of the script.

---

## How the pieces fit

1. A buyer presses `<paysignal-checkout>`. Your endpoint checks who they are, picks the price and calls the
   SDK's create-checkout. The component sends them on to the provider's page.
2. The provider calls your webhook route. The SDK verifies it, turns it into a signal, and calls your
   handlers. Your code, not PaySignal, records anything.
3. `<paysignal-manage>` opens the provider's customer portal through your endpoint. What the buyer does
   there comes back as signals.

The seven signals are `Purchased`, `Renewed`, `RenewalChanged`, `Ended`, `Refunded`, `ChargedBack` and
`ChargebackReversed`. See each SDK's README.

---

## License

[MIT](LICENSE)
