<!-- Draft comment for https://github.com/a2aproject/A2A/issues/1988. Not posted yet. -->

Building on the SSRF and signing points already raised here: there's one more option that removes the SSRF class altogether for many deployments. I've used it in a working deployment between two self-hosted agents.

### Let a server push only to destinations bound to the client's identity

Today, `TaskPushNotificationConfig.url` is supplied by the client on each request. Validating that URL (blocking private ranges, re-checking after DNS resolution, refusing redirects) is necessary, but it is a deny-list race: IPv6 forms, DNS rebinding, internal hostnames that resolve publicly, cloud metadata endpoints.

When the server already knows the client, for example through a registered OAuth client, an mTLS identity, or a signing key it has paired with, the server can push only to a webhook URL **registered with that identity beforehand**, out of band. The URL in the request is then used only to pick one of the registered destinations, or ignored. A hostile or compromised client can no longer point the server at an arbitrary host.

Suggested additions to the epic:

1. Add an AgentCard capability, e.g. `pushNotifications.destinationPolicy: "registered" | "per-request"`. The default stays `per-request` for compatibility. A server using `registered` **MUST** reject configs whose URL is not registered for the authenticated client, with a specific error rather than a silent drop.
2. For `per-request`, make URL validation a **MUST** (as proposed above): check the resolved IP at connect time, follow no redirects (or re-check every hop), and block the full private and link-local list including IPv6 and `169.254.169.254`.
3. In all modes:
   - cap the response size and the timeout of every push;
   - bound retries (e.g. at most 2, ~60 s apart);
   - keep `GetTask` polling working as the fallback, so a failed push never loses the result.
4. Push authenticity: this follows from the message-signing work in #1829. If pushes are signed like any other request, and the signature is bound to the recipient (the `A2A-Recipient` header proposed there), the receiving webhook can verify the push with the key it already trusts. There's then no separate per-config secret to distribute or leak through Get/List (#1681).

One more receiver-side rule that has been useful: accept a push only for a task the receiver **itself created with that same peer**, and answer "task not found" otherwise. Process it exactly like a polled result, idempotently, so a later poll can't produce a duplicate.

Happy to draft spec text for items 1 and 3 if this fits v1.1 scope.
