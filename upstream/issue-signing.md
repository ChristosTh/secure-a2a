<!-- New issue for https://github.com/a2aproject/A2A/issues/new (Feature request template, or blank issue).
     Title (paste into the title field):

[Feat]: Message signing (#1829): bind requests to the recipient, sign responses, bind responses to requests

     Everything below this comment is the body. -->

**TL;DR:** With the covered set proposed in #1829, a signed request can be forwarded unchanged to a different agent and still verify. Responses aren't signed, and aren't bound to the request they answer. The fixes below use standard RFC 9421 features, keep proxy survival, and come with test vectors.

### Is your feature request related to a problem? Please describe.

The message-signing proposal in #1829 (Ed25519 + RFC 9421, covered components `("@method" "@path" "content-digest")`) leaves three gaps. I found them while building Ed25519 signing of every request and response between two self-hosted A2A agents. All three can be closed with standard RFC 9421 features, and the fix keeps the proxy-survival property argued for in [this comment](https://github.com/a2aproject/A2A/issues/1829#issuecomment-4467406464).

**1. A signed request can be forwarded to a different agent.** Nothing in the signature names the agent the request was meant for. Suppose Alice's agent sends a signed request to Mallory's agent. Mallory can send it unchanged to Bob's agent, and if Bob also trusts Alice's key, it verifies:

- method, path (`/a2a` everywhere) and body are identical;
- `created` is still fresh;
- Bob has never seen the nonce, because nonce caches are per verifier.

Bob then acts on a message Alice never sent him. Freshness and nonces can't catch this, because nothing was replayed to the same verifier.

**2. Responses are not signed.** Anyone who can tamper with a response can forge the answer: a TLS-terminating hop, a compromised CDN, or a DNS takeover that yields a valid certificate. For agents that act on answers ("slot confirmed", "payment approved"), the response matters as much as the request.

**3. A signed response isn't tied to the request it answers.** A validly signed old answer can be passed off as the answer to a new question.

### Describe the solution you'd like

**Recipient binding.** Covering `@authority` is the obvious fix, but it breaks behind proxies that rewrite `Host`. Instead:

- The signer sets an `A2A-Recipient` header to the recipient's agent URL as published in its Agent Card (e.g. `https://bob.example/a2a`), and the request signature **MUST** cover it.
- The verifier **MUST** build the signature base from **its own** published URL, not from the header's value, or else compare the two exactly. If it simply trusts the header, the protection is gone.

Proxies leave the header alone, so it survives the same proxy chains as the current covered set.

**Signed responses.** When a request was signed under this extension, the response **MUST** be signed by the responder's key, covering at least `@status` and `content-digest`.

**Request-response binding.** RFC 9421 §2.4 provides the `;req` flag for this. §7.3.7 warns against covering only the request's `Signature` value, and recommends covering the request's `Signature-Input`, which carries its nonce, `created` and `keyid`:

```text
("@status" "content-digest"
 "signature-input";req;key="<label>" "@method";req "@path";req "content-digest";req "a2a-recipient";req)
```

- Because the request's `keyid` is covered, the response is also bound to the requester.
- The client must check that the response `keyid` belongs to the agent it called.
- The client needs no nonce store for responses, since each response is tied to a fresh request nonce.
- Distinct `tag` values (`a2a-request` and `a2a-response`) stop a request signature from being presented as a response signature (§7.2.7).

**Test vectors.** [`a2a-rfc9421-vectors.json`](https://github.com/ChristosTh/secure-a2a/blob/main/upstream/a2a-rfc9421-vectors.json) uses published test keys. Its generator, [`rfc9421-a2a-vectors.mjs`](https://github.com/ChristosTh/secure-a2a/blob/main/scripts/rfc9421-a2a-vectors.mjs) (Node, no dependencies), first reproduces RFC 9421 Appendix B.2.6 byte for byte. The vectors cover 13 cases:

- **Requests:** valid; `Host` rewritten by a proxy (accepted); body changed; forwarded to another agent; forwarded with `A2A-Recipient` rewritten; 300 s old (accepted) and 301 s old (rejected); nonce seen before.
- **Responses:** valid; an answer to a different request; signed by the wrong key; body changed; a request signature passed off as a response.
- **The current covered set:** the forwarding case, where the signature still verifies.

### Describe alternatives you've considered

- **Covering `@authority` or `@target-uri`:** this binds to the recipient, but breaks when a proxy rewrites `Host`. It also only works if the verifier compares the value with its own name, which is easy to forget.
- **Binding to the recipient's key id instead of its URL:** this also works, and fits deployments where agents are identified by key rather than URL. Either way, the verifier must supply its own value.
- **Covering only the request's `Signature` in the response:** RFC 9421 §7.3.7 shows why this is not enough on its own.

### Additional context

- The same properties are in a deployed scheme (`a2a-sig-v1`, documented at https://github.com/ChristosTh/secure-a2a) that runs between two personal agents, where every answer is approved by a human.
- I'm happy to turn this into PR text for the signing extension once there's a direction on where it lives.
