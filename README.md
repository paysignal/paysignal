# PaySignal

PaySignal is a library for payment integration, handling payment events and actions.

PaySignal runs in your infrastructure and stores nothing by default.
Payment data passes only between your app and your payment provider.

## Payment events

PaySignal adds the webhook endpoint the provider calls, verifies each event, and calls your handlers with a provider-neutral signal. Your app decides which signals it handles.

| Event | Signal |
|---|---|
| A checkout completed | `Purchased` |
| A subscription renewed | `Renewed` |
| Renewal was switched off, or back on | `RenewalChanged` |
| A subscription ended | `Ended` |
| A payment was refunded in full | `Refunded` |
| A payment was charged back | `ChargedBack` |
| A chargeback was reversed | `ChargebackReversed` |

## Payment actions

PaySignal makes the calls your app needs to the payment provider.

| Your app needs to | Action |
|---|---|
| Send a buyer to pay for a product or a subscription | Start a checkout |
| Let a buyer manage billing, payment method and cancellation | Open the customer portal |
| Confirm a purchase on the return page, before the webhook arrives | Read a transaction |
| End a subscription from your own app | Cancel a subscription |

## How it works

Configure PaySignal in your backend and add its web components to your app UI.

```
Browser                   Your backend                       Provider
-------                   ------------                       --------
<paysignal-buy>       ->  your endpoint  ->  PaySignal  ->   start checkout
<paysignal-checkout>  -------------------------------------> payment form
<paysignal-portal>    ->  your endpoint  ->  PaySignal  ->   open portal
                          your code      ->  PaySignal  ->   read transaction
                          your code      ->  PaySignal  ->   cancel subscription

                          your handlers  <-  PaySignal  <-   webhooks
```

The buy button starts the checkout through your backend and sends the buyer
to where the provider's own form takes the payment: your checkout page with
Paddle, Stripe's hosted page with Stripe. The provider then reports it to
your webhook.

The portal button opens the provider's customer portal, where the buyer changes their payment method, cancels or
downloads invoices. Card details and invoices stay with the provider; your app never holds them. It keeps only
what the signals tell it: who bought what, and whether it still stands.

## Contract

The webhook route, your app's two endpoints and the signals are defined in [`spec/`](spec), as OpenAPI. Both
packages below are built to it, and the web components work with any backend that is.

## Packages

### PaySignal for ASP.NET Core

[github.com/paysignal/paysignal-dotnet](https://github.com/paysignal/paysignal-dotnet)  -  NuGet package `PaySignal`  -  .NET 8.0+

The settings go in `appsettings.json`, under `PaySignal`. For Paddle:

```json
{
  "PaySignal": {
    "Paddle": {
      "ApiUrl": "https://api.paddle.com",
      "ApiKey": "…",
      "WebhookSecret": "…",
      "CheckoutSigningKey": "…"
    }
  }
}
```

`ApiUrl` is `https://sandbox-api.paddle.com` for the sandbox. For Stripe:

```json
{
  "PaySignal": {
    "Stripe": {
      "SecretKey": "sk_live_…",
      "WebhookSecret": "whsec_…",
      "CheckoutSigningKey": "…"
    }
  }
}
```

A `sk_test_` key is for test mode. `CheckoutSigningKey` is a long random
secret of your own, such as `openssl rand -base64 32`.

Register the provider, `AddPaddle()` or `AddStripe()`, and a handler for
each signal your app acts on:

```csharp
builder.Services
    .AddPaySignal(builder.Configuration)   // reads the PaySignal section
    .AddPaddle()                           // or .AddStripe()
    .AddHandler<Purchased, GrantAccess>();

app.MapPaySignal();   // POST /paysignal/webhook/{provider}
```

```csharp
public sealed class GrantAccess : IPaymentHandler<Purchased>
{
    public Task HandleAsync(Purchased signal, CancellationToken cancellationToken)
    {
        // signal.Subject and signal.Item are what your server sent with the checkout.
        return Task.CompletedTask;
    }
}
```

The actions go through `IPaySignal`, from routes of your own. The checkout route is the one `<paysignal-buy>`
posts to: it receives the `item` the buyer chose, checks who is asking, maps the item to a price in the provider,
and starts the checkout. The item name comes back to you in `Purchased.Item`, so it's your own identifier for what
was bought: a product, a service or a subscription.

```csharp
// record CheckoutBody(string Item);   what <paysignal-buy> posts
app.MapPost("/api/checkout", async (CheckoutBody body, ClaimsPrincipal user, IPaySignal paySignal, CancellationToken ct) =>
{
    var priceId = Catalogue.PriceFor(body.Item);   // your own item → the provider's price id, never from the request
    // UserId(user) is the subject: your opaque id for the buyer, never an email, since the provider keeps it.
    var session = await paySignal.CreateCheckoutAsync(new CheckoutRequest(priceId, UserId(user), body.Item), cancellationToken: ct);
    return Results.Ok(session);   // { transactionId, checkoutUrl }, which the element follows
}).RequireAuthorization();
```

With Stripe, the request also takes `ReturnUrl`: the page Stripe's hosted
checkout sends the buyer back to, with `_ptxn` set to the session's id.

### PaySignal Web Components

[github.com/paysignal/paysignal-ui](https://github.com/paysignal/paysignal-ui)  -  npm package `@paysignal/ui`

Load the bundle, `dist/browser/paysignal-ui.js` from the package, once in the page's `<head>`:

```html
<script defer src="paysignal-ui.js"></script>
```

#### Buying

On a pricing page, one `<paysignal-buy>` per thing to buy:

```html
<paysignal-buy 
    item="pro" 
    label="Go Pro"
    endpoint="/api/checkout" 
    checkout-url="https://checkout.example.com/"
    >
</paysignal-buy>
```

| Attribute | |
|---|---|
| `item` | Your app's name for what is being bought. The element posts it to `endpoint`, and it comes back in `Purchased.Item` |
| `endpoint` | The checkout route of your own app, the one above. It answers with `{ transactionId, checkoutUrl }` |
| `checkout-url` | The page where the buyer pays, below. The button sends them there with the transaction id. Leave it out with Stripe: the button then goes to the `checkoutUrl` your route returned, Stripe's hosted page |

#### Paying

With Paddle, the checkout page is a static page of yours with one
`<paysignal-checkout>`, given the provider's client token. It loads the
provider's script and opens its payment form, then sends the buyer on to
`return-url`. It is a separate URL so it can live on its own domain, keeping
the provider's script and its Content-Security-Policy out of your app.
`checkout-page/index.html` in the paysignal-ui repo is this page, ready to
deploy:

```html
<paysignal-checkout
    client-token="live_…"
    return-url="https://your.app/activate"
    >
</paysignal-checkout>
```

| Attribute | |
|---|---|
| `client-token` | The provider's client-side token for the environment: Paddle's starts with `test_` for the sandbox and `live_` for live |
| `return-url` | Your page the buyer lands on after paying. It can arrive before the webhook, so it confirms the purchase with `GetPurchaseAsync` (read a transaction) |

#### Managing

In the buyer's account settings, once they have bought:

```html
<paysignal-portal 
    label="Manage billing"
    endpoint="/api/billing/portal" 
    >
</paysignal-portal>
```

| Attribute | |
|---|---|
| `endpoint` | The portal route of your own app. It calls `CreatePortalSessionAsync` and answers `{ portalUrl }`, which the element opens in a new tab |

## Admin area

An opt-in page for your staff, embedded in the ASP.NET Core package and served by the same `MapPaySignal()`
at `/paysignal/admin`. It answers the question a webhook integration can't otherwise answer: did every event the
provider sent actually arrive, and what happened to it.

```csharp
builder.Services
    .AddPaySignal(builder.Configuration)
    .AddPaddle()
    .AddAdmin(admin => admin
        .AllowAccess(context => ValueTask.FromResult(IsStaff(context.User)))   // required: who may open it
        .UseDynamoDb("myapp-paysignal-log"));                                 // using PaySignal.DynamoDb
```

| Page | Shows |
|---|---|
| Deliveries | Every webhook delivery: when it arrived, whether it was accepted, ignored or rejected, the signal it raised, and how each handler did. Ids and codes only, never a body, an email or an amount |
| Setup | This app's settings checked live against the provider's account: the key and its environment, whether a webhook destination (Paddle) or endpoint (Stripe) points at this app and is subscribed to every event PaySignal maps, and whether it signs with this app's webhook secret. Stripe shows an endpoint's secret only when it is made, so for Stripe that one can't be checked, and the page says so |
| Reconciliation | The provider's own record of what it sent, over the last 7 days, against what the log received. An event the provider never sent, a delivery marked sent that never arrived, and a delivery that was rejected or failed are each flagged |
| Pulse | Deliveries per day for two weeks, by outcome and signal, and how long after the event they arrived |
| Send test event | Fires a real event from Paddle's simulator at this app's webhook and shows whether it landed. Stripe has no simulator to call |

`AllowAccess` is the only gate, run on every call the page makes: never "any signed-in user", since the log spans
every customer. The delivery log is the one thing PaySignal stores, in a DynamoDB table you create (`pk` and `sk`
strings, time to live on `expiresAt`); entries expire after 90 days. Without a store, the page opens and says the
log is off. `<paysignal-admin>` is a link to the page for your own admin.

## Docs

[paysignal.dev/docs](https://paysignal.dev/docs/)

---

Licensed under the MIT License. See [LICENSE](LICENSE) for full terms.
