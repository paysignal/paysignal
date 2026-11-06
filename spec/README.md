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
checkout-session and portal-session routes are the app's; the SDK supplies the provider call behind them, and
its result serialises to the `CheckoutSession` shape, so the app can answer with it as it is. An SDK that
serialises a signal writes the `Signal` JSON.

The JSON is camelCase throughout. The one snake_case name is `txn_id`, a query parameter of the checkout page,
which is a URL rather than JSON.

### paysignal-ui

`src/api.ts` mirrors the `CheckoutSession` and `PortalSession` shapes by hand, and its component tests answer
with them as `paysignal-dotnet` writes them.

### Fixtures

[`fixtures/`](fixtures) holds real provider payloads, recorded in the sandbox and scrubbed, each beside the
signal it raises, in the `Signal` JSON. An SDK in any language reads the same files and must raise the same
signals; see [`fixtures/README.md`](fixtures/README.md).

### What checks it

- `node run.mjs spec lint`, from the root of this repo, lints `openapi.yaml` with the rules in `redocly.yaml`.
- `node run.mjs spec fixtures` checks that no fixture points at a person, and validates every signal a fixture
  records against the schemas here. The signal schemas name every field a signal has, so a fixture with a field
  they don't name fails.
- This repo's CI runs both on every pull request.
- `paysignal-dotnet`'s tests raise each fixture's signal, serialise it, and compare the JSON with the fixture's,
  so its JSON is the spec's. They also check its `CheckoutSession` against the shape here.

The repo's [README](../README.md#what-is-checked-against-what) has the full list.

## The admin area: .NET only

`paysignal-dotnet` serves an admin page, with its own JSON API, at `{prefix}/admin`. It is not part of this
contract. The page is built in `paysignal-ui` (`src/admin/`) and `paysignal-dotnet` embeds a frozen copy of it,
so the JSON between them is owned by those two repos together: a change to it is made in both, and their tests
check each side. Its routes stay out of `openapi.yaml`. A backend in another language serves no admin page unless
it serves those routes the way `paysignal-dotnet` does.

## Route prefix

The webhook's route prefix is configurable per app (the .NET SDK defaults to `paysignal`). The spec uses
`/{prefix}` as a placeholder.

## License

[MIT](../LICENSE)
