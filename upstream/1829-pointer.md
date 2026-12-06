<!-- Short comment for https://github.com/a2aproject/A2A/issues/1829, posted AFTER the new issue exists.
     Replace #2578 with the new issue's number. -->

I opened #2578 with three gaps in the current covered set, each with a fix that stays within RFC 9421 and keeps proxy survival:

- a signed request can be forwarded unchanged to a different agent that trusts the same sender;
- responses aren't signed;
- responses aren't bound to the request they answer.

It includes test vectors (13 cases) whose generator also reproduces RFC 9421 B.2.6. Feedback from people implementing this would be very welcome.
