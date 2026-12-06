<!-- Short comment for https://github.com/a2aproject/A2A/issues/1988, posted AFTER the PR is open.
     Replace #PPPP with the PR's number and #2578 with the signing issue's number. -->

I opened #PPPP with spec text for the SSRF part of this epic (§13.2):

- the missing IPv4/IPv6 ranges and the cloud metadata address;
- checking the resolved IP at connect time (DNS rebinding);
- no redirects and capped response sizes;
- an option to accept only webhook URLs registered beforehand for an already-established client identity.

The last one removes SSRF for client-supplied URLs instead of filtering it. It stays at **SHOULD**, with no protocol change.

On authenticating pushes: if pushes are signed like any other request, with the signature bound to the recipient as proposed in #2578, the webhook can verify them with a key it already trusts. There's then no per-config secret to distribute or leak through Get/List (#1681).
