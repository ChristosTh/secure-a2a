<!-- Draft comment for https://github.com/a2aproject/A2A/issues/1829. Not posted yet. -->

Thanks for driving this. I've built Ed25519 signing for every request and response between two self-hosted A2A agents, and I'd like to suggest three additions that make the scheme safer without leaving RFC 9421. All three are standard RFC 9421 features. Test vectors are linked at the end.

### 1. Bind the signature to the recipient (and require the verifier to check it)

With the covered set `("@method" "@path" "content-digest")`, nothing names the agent the request was meant for. If Alice's agent sends a signed request to Mallory's agent, Mallory can replay it byte for byte to Bob's agent. If Bob also trusts Alice's key, the request verifies: method, path (`/a2a` everywhere) and body are unchanged, and Bob has never seen that nonce, because nonce caches are per verifier. Bob then acts on a message Alice never sent to him.

Suggested text:

- Request signatures **MUST** cover `@authority` (and `@path`).
- The verifier **MUST** compare the covered `@authority` with its own configured public authority, not with whatever `Host` the request arrived with. In RFC 9421 the value comes from the message itself, so covering it is not enough on its own. A server that routes by IP or sits behind a proxy will happily verify `mallory.example` unless it checks.

### 2. Sign responses too

A signed request with an unsigned response still lets anyone who can tamper with the response forge the answer: a TLS-terminating proxy, a compromised CDN, or a DNS takeover that yields a valid certificate. For agents that act on answers ("slot confirmed", "payment approved"), the response matters as much as the request. Suggested text: when the request carried a signature under this extension, the response **MUST** be signed with the responder's key, covering at least `@status` and `content-digest`.

### 3. Bind each response to the request it answers

Without this, a validly signed old answer can be replayed as the answer to a new question. RFC 9421 §2.4 provides the `;req` flag for this. RFC 9421 §7.3.7 warns against covering only the request's `Signature` value, and recommends covering the request's `Signature-Input`, which carries its nonce, `created` and `keyid`. Suggested response covered set:

```
("@status" "content-digest"
 "signature-input";req;key="<label>" "@method";req "@authority";req "@path";req "content-digest";req)
```

with `created`, `nonce`, `keyid`, `alg` and `tag`. Because `signature-input;req` includes the requester's `keyid`, the response is also bound to the requester. The client checks that the response `keyid` belongs to the agent it called. It doesn't need a separate nonce store for responses, because each response is tied to a fresh request nonce.

Using distinct `tag` values (`a2a-request` and `a2a-response`) also stops a request signature from being confused with a response signature (RFC 9421 §7.2.7).

### Test vectors

I published vectors for this profile, all with test keys: <LINK TO upstream/a2a-rfc9421-vectors.json>. The generator first reproduces RFC 9421 Appendix B.2.6 byte for byte. It then covers:

- a valid request and a valid response;
- a changed body;
- a request forwarded to another agent;
- a timestamp at 300 s (accepted) and at 301 s (rejected);
- a nonce that has been seen before;
- a response to a different request;
- a response signed by a different key;
- the forwarding case under the current covered set, with a signature that still verifies.

Generator: <LINK TO scripts/rfc9421-a2a-vectors.mjs> (Node, no dependencies).

I'm happy to turn this into a PR against the extension text once there's a direction on where it lives.
