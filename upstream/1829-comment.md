<!-- Draft comment for https://github.com/a2aproject/A2A/issues/1829. Not posted yet.
     Checked against all 143 comments on 2026-12-06: none raise recipient binding, response signing or
     request-response binding. Replay window (300 s) and nonce rules are already covered there, so not repeated. -->

I've built Ed25519 signing for every request and response between two self-hosted A2A agents. I'd like to suggest three additions to the wire layer. They are all standard RFC 9421 features, and they keep the proxy-survival property argued for [upthread](https://github.com/a2aproject/A2A/issues/1829#issuecomment-4467406464). Test vectors are linked at the end.

### 1. Bind each request to its recipient

With `("@method" "@path" "content-digest")`, nothing names the agent the request was meant for. Suppose Alice's agent sends a signed request to Mallory's agent. Mallory can send it unchanged to Bob's agent, and if Bob also trusts Alice's key, it verifies:

- method, path (`/a2a` everywhere) and body are identical;
- `created` is still fresh;
- Bob has never seen the nonce, because nonce caches are per verifier.

Bob then acts on a message Alice never sent him. Freshness and nonces can't catch this, because nothing has been replayed to the same verifier.

Covering `@authority` is the obvious fix, but it fails behind proxies that rewrite `Host`, which is the reason that component was left out. Instead:

- The signer sets an `A2A-Recipient` header to the recipient's agent URL as published in its Agent Card (e.g. `https://bob.example/a2a`), and the request signature **MUST** cover it.
- The verifier **MUST** build the signature base from **its own** published URL, not from the header's value, or else compare the two exactly. If it simply trusts the header, the protection is gone.

Proxies leave the header alone, so it survives the same proxy chains as the current set. The vectors include a request whose `Host` a reverse proxy rewrote; it still verifies.

### 2. Sign responses too

A signed request with an unsigned response still lets anyone who can tamper with the response forge the answer: a TLS-terminating hop, a compromised CDN, or a DNS takeover that yields a valid certificate. For agents that act on answers ("slot confirmed", "payment approved"), the response matters as much as the request. Suggested text: when a request was signed under this extension, the response **MUST** be signed by the responder's key, covering at least `@status` and `content-digest`.

### 3. Bind each response to the request it answers

Without this, a validly signed old answer can be passed off as the answer to a new question. RFC 9421 §2.4 provides the `;req` flag for this. §7.3.7 warns against covering only the request's `Signature` value, and recommends covering the request's `Signature-Input`, which carries its nonce, `created` and `keyid`:

```
("@status" "content-digest"
 "signature-input";req;key="<label>" "@method";req "@path";req "content-digest";req "a2a-recipient";req)
```

Because the request's `keyid` is covered, the response is also bound to the requester. The client must check that the response `keyid` belongs to the agent it called. It needs no separate nonce store for responses, since each one is tied to a fresh request nonce. Distinct `tag` values (`a2a-request` and `a2a-response`) stop a request signature from being presented as a response signature (§7.2.7).

### Test vectors

[`a2a-rfc9421-vectors.json`](https://github.com/ChristosTh/secure-a2a/blob/main/upstream/a2a-rfc9421-vectors.json) uses published test keys. Its generator, [`rfc9421-a2a-vectors.mjs`](https://github.com/ChristosTh/secure-a2a/blob/main/scripts/rfc9421-a2a-vectors.mjs) (Node, no dependencies), first reproduces RFC 9421 Appendix B.2.6 byte for byte. The vectors cover 13 cases:

- **Requests:** valid; `Host` rewritten by a proxy (accepted); body changed; forwarded to another agent; forwarded with `A2A-Recipient` rewritten; 300 s old (accepted) and 301 s old (rejected); nonce seen before.
- **Responses:** valid; an answer to a different request; signed by the wrong key; body changed; a request signature passed off as a response.
- **The current covered set:** a demonstration of the forwarding case, where the signature still verifies.

Happy to turn this into PR text for the extension once there's a direction on where it lives.
