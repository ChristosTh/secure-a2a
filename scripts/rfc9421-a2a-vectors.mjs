// Test vectors for an A2A message-signing profile on RFC 9421 (HTTP Message Signatures) with Ed25519,
// adding the three properties our a2a-sig-v1 scheme has: recipient binding, signed responses, and responses
// bound to the request they answer. Node.js >= 18, no dependencies.
//
//   node scripts/rfc9421-a2a-vectors.mjs            # self-check, then print vectors as JSON
//   node scripts/rfc9421-a2a-vectors.mjs --check    # self-check only
//
// The self-check first reproduces RFC 9421 Appendix B.2.6 byte for byte (Ed25519 is deterministic), so the
// signature-base code below is tested against the standard, not only against itself.
// All keys here are PUBLISHED TEST KEYS. Never use them for a real agent.
import crypto from "node:crypto";

// ---------- minimal RFC 9421 signature base (only what this profile needs) ----------

// A covered component: { name, req?, key? }. `values` maps each serialized identifier to its value.
const ident = (c) => `"${c.name}"${c.req ? ";req" : ""}${c.key ? `;key="${c.key}"` : ""}`;

function sigParams(components, params) {
  const list = `(${components.map(ident).join(" ")})`;
  const p = params.map(([k, v]) => (typeof v === "number" ? `;${k}=${v}` : `;${k}="${v}"`)).join("");
  return list + p;
}

function signatureBase(components, values, params) {
  const lines = components.map((c) => {
    const id = ident(c);
    if (!(id in values)) throw new Error(`no value for ${id}`);
    return `${id}: ${values[id]}`;
  });
  lines.push(`"@signature-params": ${sigParams(components, params)}`);
  return lines.join("\n");
}

const sign = (key, base) => crypto.sign(null, Buffer.from(base, "utf8"), key).toString("base64");
const verifySig = (pub, base, b64) => crypto.verify(null, Buffer.from(base, "utf8"), pub, Buffer.from(b64, "base64"));
const contentDigest = (body) => `sha-256=:${crypto.createHash("sha256").update(body).digest("base64")}:`;

// ---------- keys (published test keys only) ----------

const fromSeed = (seed) => crypto.createPrivateKey({
  key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
// RFC 9421 Appendix B.1.4 test-key-ed25519 (published in the RFC; its JWK "d" value, as hex) -> used as Alice.
const ALICE = fromSeed(Buffer.from("9f8362f87a484a954e6e740c5b4c0e84229139a20aa8ab56ff66586f6a7d29c5", "hex"));
// Seed of 32 bytes 0x01 (the a2a-sig-v1 test key in references/signature-scheme.md) -> used as Bob.
const BOB = fromSeed(Buffer.alloc(32, 1));
const MALLORY = fromSeed(Buffer.alloc(32, 2));
const pubB64 = (k) => crypto.createPublicKey(k).export({ format: "der", type: "spki" }).subarray(12).toString("base64");

// ---------- 1. reproduce RFC 9421 B.2.6 ----------

function checkRfcVector() {
  const comps = ["date", "@method", "@path", "@authority", "content-type", "content-length"].map((name) => ({ name }));
  const values = { '"date"': "Tue, 20 Apr 2021 02:07:55 GMT", '"@method"': "POST", '"@path"': "/foo",
    '"@authority"': "example.com", '"content-type"': "application/json", '"content-length"': "18" };
  const base = signatureBase(comps, values, [["created", 1618884473], ["keyid", "test-key-ed25519"]]);
  const expected = "wqcAqbmYJ2ji2glfAMaRy4gruYYnx2nEFN2HN6jrnDnQCK1u02Gb04v9EDgwUPiu4A0w6vuQv5lIp5WPpBKRCw==";
  if (sign(ALICE, base) !== expected) throw new Error("RFC 9421 B.2.6 vector mismatch");
}

// ---------- 2. the proposed A2A profile ----------
//
// Recipient binding uses a covered `A2A-Recipient` header holding the recipient agent's URL (as in its Agent Card),
// NOT `@authority`: proxies may rewrite Host, and a covered @authority is only useful if the verifier compares it
// with its own name anyway. The verifier rebuilds the base with ITS OWN URL, never the value the message carries.

const T = 1790000000;
const REQ_COMPONENTS = ["@method", "@path", "content-digest", "a2a-recipient"].map((name) => ({ name }));
const RES_COMPONENTS = [
  { name: "@status" }, { name: "content-digest" },
  { name: "signature-input", req: true, key: "a2a" }, // carries the request's nonce, created and keyid
  { name: "@method", req: true }, { name: "@path", req: true }, { name: "content-digest", req: true },
  { name: "a2a-recipient", req: true },
];
const BOB_URL = "https://bob.example/a2a", MALLORY_URL = "https://mallory.example/a2a";

function signRequest({ key, keyid, method = "POST", recipient, host, path = "/a2a", body, created = T, nonce }) {
  const params = [["created", created], ["nonce", nonce], ["keyid", keyid], ["alg", "ed25519"], ["tag", "a2a-request"]];
  const values = { '"@method"': method, '"@path"': path, '"content-digest"': contentDigest(body),
    '"a2a-recipient"': recipient };
  const base = signatureBase(REQ_COMPONENTS, values, params);
  const sigInput = sigParams(REQ_COMPONENTS, params);
  return { method, host: host ?? new URL(recipient).host, path, body, headers: { "A2A-Recipient": recipient,
    "Content-Digest": values['"content-digest"'], "Signature-Input": `a2a=${sigInput}`,
    "Signature": `a2a=:${sign(key, base)}:` }, signatureBase: base, sigInput };
}

function responseValues(status, resDigest, request) {
  return { '"@status"': String(status), '"content-digest"': resDigest,
    '"signature-input";req;key="a2a"': request.sigInput, '"@method";req': request.method,
    '"@path";req': request.path, '"content-digest";req': request.headers["Content-Digest"],
    '"a2a-recipient";req': request.headers["A2A-Recipient"] };
}

function signResponse({ key, keyid, request, status = 200, body, created = T + 1, nonce }) {
  const params = [["created", created], ["nonce", nonce], ["keyid", keyid], ["alg", "ed25519"], ["tag", "a2a-response"]];
  const base = signatureBase(RES_COMPONENTS, responseValues(status, contentDigest(body), request), params);
  return { status, body, headers: { "Content-Digest": contentDigest(body),
    "Signature-Input": `a2a=${sigParams(RES_COMPONENTS, params)}`, "Signature": `a2a=:${sign(key, base)}:` },
    signatureBase: base };
}

const parseParams = (sigInput) => Object.fromEntries([...sigInput.matchAll(/;(\w+)=("([^"]*)"|\d+)/g)]
  .map((m) => [m[1], m[3] ?? Number(m[2])]));
const paramList = (p) => [["created", p.created], ["nonce", p.nonce], ["keyid", p.keyid], ["alg", p.alg], ["tag", p.tag]];

// A deliberately small verifier: it rebuilds the base from what IT knows (its own URL, the request it actually
// sent) rather than trusting values the message claims. Host is ignored, so a proxy rewriting it changes nothing.
function verifyRequest(msg, { pub, ownUrl, now = T, seenNonces = new Set() }) {
  const p = parseParams(msg.headers["Signature-Input"]);
  if (p.tag !== "a2a-request") return "reject: not a request signature";
  if (msg.headers["A2A-Recipient"] !== ownUrl) return "reject: signed for another recipient";
  if (Math.abs(now - p.created) > 300) return "reject: stale";
  if (seenNonces.has(p.nonce)) return "reject: replayed nonce";
  if (contentDigest(msg.body) !== msg.headers["Content-Digest"]) return "reject: body does not match digest";
  const values = { '"@method"': msg.method, '"@path"': msg.path, '"content-digest"': msg.headers["Content-Digest"],
    '"a2a-recipient"': ownUrl };
  const sig = msg.headers.Signature.match(/^a2a=:(.*):$/)[1];
  return verifySig(pub, signatureBase(REQ_COMPONENTS, values, paramList(p)), sig) ? "accept" : "reject: bad signature";
}

function verifyResponse(res, { pub, sentRequest }) {
  const p = parseParams(res.headers["Signature-Input"]);
  if (p.tag !== "a2a-response") return "reject: not a response signature";
  if (contentDigest(res.body) !== res.headers["Content-Digest"]) return "reject: body does not match digest";
  const base = signatureBase(RES_COMPONENTS, responseValues(res.status, res.headers["Content-Digest"], sentRequest),
    paramList(p));
  const sig = res.headers.Signature.match(/^a2a=:(.*):$/)[1];
  return verifySig(pub, base, sig) ? "accept" : "reject: not an answer to this request";
}

// The covered set currently proposed in a2aproject/A2A#1829, for the forwarding demonstration.
const C1829 = ["@method", "@path", "content-digest"].map((name) => ({ name }));

function build() {
  const pubAlice = crypto.createPublicKey(ALICE), pubBob = crypto.createPublicKey(BOB);
  const body = '{"jsonrpc":"2.0","id":"1","method":"SendMessage","params":{"message":{"messageId":"m-1",'
    + '"role":"ROLE_USER","parts":[{"text":"Please cancel Friday."}]}}}';
  const resBody = '{"jsonrpc":"2.0","id":"1","result":{"task":{"id":"t-1","status":{"state":"TASK_STATE_INPUT_REQUIRED"}}}}';
  const req = signRequest({ key: ALICE, keyid: "alice-key", recipient: BOB_URL, body, nonce: "bm9uY2UtcmVxdWVzdC0wMDE" });
  const res = signResponse({ key: BOB, keyid: "bob-key", request: req, body: resBody, nonce: "bm9uY2UtcmVzcG9uc2UtMDE" });

  // Alice also asked Bob something else; Bob's answer to THAT must not pass as the answer to req.
  const req2 = signRequest({ key: ALICE, keyid: "alice-key", recipient: BOB_URL, body: body.replace("m-1", "m-2"),
    nonce: "bm9uY2UtcmVxdWVzdC0wMDI" });
  const res2 = signResponse({ key: BOB, keyid: "bob-key", request: req2, body: resBody, nonce: "bm9uY2UtcmVzcG9uc2UtMDI" });

  // Forwarding: Alice signs a request for Mallory's agent; Mallory sends it, unchanged, to Bob's host.
  const toMallory = signRequest({ key: ALICE, keyid: "alice-key", recipient: MALLORY_URL, body,
    nonce: "bm9uY2UtZm9yLW1hbGxvcnk" });
  const forwarded = { ...toMallory, host: "bob.example" };
  // The same forward, with the A2A-Recipient header rewritten to Bob's URL: must still fail (it is signed).
  const forwardedRelabelled = { ...forwarded, headers: { ...forwarded.headers, "A2A-Recipient": BOB_URL } };
  // A reverse proxy in front of Bob rewrites Host: must still pass (Host is not covered).
  const viaProxy = { ...req, host: "backend.internal:8080" };

  // Under the #1829 covered set the signature base names no recipient, so the forward verifies at Bob.
  const p1829 = [["created", T], ["nonce", "bm9uY2UtZm9yLW1hbGxvcnk"], ["keyid", "alice-key"]];
  const base1829 = signatureBase(C1829, { '"@method"': "POST", '"@path"': "/a2a",
    '"content-digest"': contentDigest(body) }, p1829);
  const sig1829 = sign(ALICE, base1829);
  const forwardedVerifiesAtBob = verifySig(pubAlice, base1829, sig1829); // Bob has never seen that nonce

  const tampered = { ...req, body: body.replace("Friday", "everything") };
  const mallorySignedRes = signResponse({ key: MALLORY, keyid: "bob-key", request: req, body: resBody,
    nonce: "bm9uY2UtcmVzcG9uc2UtTU0" });
  // A request signature presented as if it were a response signature (tag confusion).
  const reqAsRes = { status: 200, body, headers: { "Content-Digest": req.headers["Content-Digest"],
    "Signature-Input": req.headers["Signature-Input"], "Signature": req.headers.Signature } };

  const atBob = { pub: pubAlice, ownUrl: BOB_URL };
  const cases = [
    ["request: valid", verifyRequest(req, atBob), "accept"],
    ["request: Host rewritten by a reverse proxy", verifyRequest(viaProxy, atBob), "accept"],
    ["request: body changed", verifyRequest(tampered, atBob), "reject"],
    ["request: signed for another agent, forwarded unchanged", verifyRequest(forwarded, atBob), "reject"],
    ["request: forwarded with A2A-Recipient rewritten", verifyRequest(forwardedRelabelled, atBob), "reject"],
    ["request: 300 s old", verifyRequest(req, { ...atBob, now: T + 300 }), "accept"],
    ["request: 301 s old", verifyRequest(req, { ...atBob, now: T + 301 }), "reject"],
    ["request: nonce seen before", verifyRequest(req, { ...atBob, seenNonces: new Set(["bm9uY2UtcmVxdWVzdC0wMDE"]) }),
      "reject"],
    ["response: valid", verifyResponse(res, { pub: pubBob, sentRequest: req }), "accept"],
    ["response: answer to a different request", verifyResponse(res2, { pub: pubBob, sentRequest: req }), "reject"],
    ["response: signed by someone other than the agent asked", verifyResponse(mallorySignedRes,
      { pub: pubBob, sentRequest: req }), "reject"],
    ["response: body changed", verifyResponse({ ...res, body: resBody.replace("INPUT_REQUIRED", "COMPLETED") },
      { pub: pubBob, sentRequest: req }), "reject"],
    ["response: a request signature passed off as a response", verifyResponse(reqAsRes,
      { pub: pubAlice, sentRequest: req }), "reject"],
  ];
  for (const [name, got, want] of cases) {
    if (!got.startsWith(want)) throw new Error(`${name}: expected ${want}, got ${got}`);
  }
  if (!forwardedVerifiesAtBob) throw new Error("forwarding demo: expected the #1829 signature to verify at Bob");

  return {
    description: "A2A message signing on RFC 9421 + Ed25519 with recipient binding (covered A2A-Recipient header), "
      + "signed responses and request-response binding. Published test keys only; never use them for a real agent.",
    keys: { "alice-key": { note: "RFC 9421 B.1.4 test-key-ed25519", publicKeyRaw: pubB64(ALICE) },
      "bob-key": { note: "Ed25519 seed of 32 bytes 0x01", publicKeyRaw: pubB64(BOB) },
      "mallory-key": { note: "Ed25519 seed of 32 bytes 0x02", publicKeyRaw: pubB64(MALLORY) } },
    request: { method: req.method, host: req.host, path: req.path, body, headers: req.headers,
      signatureBase: req.signatureBase },
    response: { status: res.status, body: resBody, headers: res.headers, signatureBase: res.signatureBase },
    expectedOutcomes: cases.map(([name, got]) => ({ case: name, outcome: got })),
    forwardingDemo: {
      claim: "With the covered set (\"@method\" \"@path\" \"content-digest\"), a request Alice signed for "
        + "mallory.example verifies unchanged at bob.example, which also trusts Alice.",
      signatureBase: base1829, signature: sig1829, verifiesAtBob: forwardedVerifiesAtBob },
  };
}

checkRfcVector();
const out = build();
if (process.argv.includes("--check")) console.log("OK: RFC 9421 B.2.6 reproduced; all A2A profile cases behave as expected");
else console.log(JSON.stringify(out, null, 2));
