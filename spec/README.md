# The PaySignal spec

OpenAPI specification for PaySignal's contracts: the webhook route a backend SDK serves, the two endpoints
[`paysignal-ui`](https://github.com/paysignal/paysignal-ui) calls on the app, the URL the checkout page is
opened with, and the seven signals every SDK raises.

Any backend that satisfies this contract works with `paysignal-ui` and with the providers PaySignal supports,
whatever language it is written in.

## What it covers

| Route | Served by | Called by |
|-------|-----------|-----------|
| `POST /{prefix}/webhook/{provider}` | the backend SDK | the payment provider |
| `POST /checkout-session` | the app (the path is its own) | `<paysignal-checkout>` in button mode |
| `POST /portal-session` | the app (the path is its own) | `<paysignal-manage>` |
| `GET /` on the checkout page | a static page with `<paysignal-checkout>` in page mode | the buyer's browser, sent there after checkout-session |

The signals (`Purchased`, `Renewed`, `RenewalChanged`, `Ended`, `Refunded`, `ChargedBack`,
`ChargebackReversed`) are schemas under `components`. They are not sent over HTTP: they are what an SDK hands to
the app's handlers, and the webhook route's description says which provider event raises which.

## Usage

### Backend implementations

Use `openapi.yaml` as your build target. The webhook route is the part an SDK implements itself: the signature
check per provider, the event-to-signal table, and the status codes, which are what the provider acts on. The
checkout-session and portal-session routes are the app's; the SDK supplies the provider call behind them.

### paysignal-ui

`src/api.ts` mirrors the `CheckoutSession` and `PortalSession` shapes by hand.

Nothing checks either side against this file yet. `paysignal-dotnet` and `paysignal-ui` were written to the
same rules and are tested separately, `paysignal-dotnet` also against the recorded payloads in `fixtures/`.

### Fixtures

[`fixtures/`](fixtures) holds real provider payloads, recorded in the sandbox and scrubbed, each beside the
signal it raises. An SDK in any language reads the same files and must raise the same signals; see
[`fixtures/README.md`](fixtures/README.md).

### Linting

`node run.mjs spec lint`, from the root of this repo, lints `openapi.yaml` with the rules in `redocly.yaml`.

## Route prefix

The webhook's route prefix is configurable per app (the .NET SDK defaults to `paysignal`). The spec uses
`/{prefix}` as a placeholder.

## License

[MIT](../LICENSE)
