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
| `paysignal-ui` | `paysignal/paysignal-ui` | `@paysignal/ui` (npm) | TypeScript |
| `paysignal-dotnet` | `paysignal/paysignal-dotnet` | `PaySignal` (NuGet) | C# / .NET |

None is published yet.

`paysignal-ui` is framework-agnostic. It depends only on two JSON shapes your own endpoints return, not on the
backend language, so any backend that returns them works with it unchanged. [`spec/`](spec) defines those shapes,
the webhook route and the signals, and is what a backend in another language is built to. More backend SDKs
(PHP, Node, Python) would be more repos beside `paysignal-dotnet`.

---

## Repositories

| Repo | Purpose |
|------|---------|
| `paysignal/paysignal` | This repo: the endpoint contract in `spec/` (webhook route, the two JSON shapes, the signals), design, and the local layout that ties the SDKs together |
| `paysignal/paysignal-ui` | The checkout and manage-billing web components |
| `paysignal/paysignal-dotnet` | The .NET package |
| `paysignal/paysignal-demo` | A minimal app for developing the admin area locally, with sample deliveries |

## Repository structure

```
paysignal/                      ← this repo
├── spec/                       ← the endpoint contract: openapi.yaml
│   └── fixtures/               ← real provider payloads, scrubbed, each beside the signal it raises
├── scripts/                    ← run.mjs's helpers, and scrub-fixtures.mjs, which scrubs recorded payloads
└── repos/                      ← gitignored
    ├── paysignal-ui/           ← a clone of paysignal/paysignal-ui
    ├── paysignal-dotnet/       ← a clone of paysignal/paysignal-dotnet
    ├── paysignal-demo/         ← a clone of paysignal/paysignal-demo
    └── paysignal-pages/        ← the paysignal site, a placeholder for now
```

`repos/` is gitignored. Each SDK and the demo are independent repos cloned into it under their
GitHub names, the same layout lpdf and AuthStack use. The demo references the .NET SDK next to it by path, so
it builds only inside this layout. An app that lives beside this folder can reference the SDKs by local path while they change, and by
published package once they are stable.

`run.mjs` builds and tests across the clones from this folder: `node run.mjs all test` is what CI runs, and
`node run.mjs dotnet|ui|spec <command>` does one part. `node run.mjs` with no arguments lists the commands.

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
