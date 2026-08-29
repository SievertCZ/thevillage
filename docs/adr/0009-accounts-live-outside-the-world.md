# ADR-0009: Accounts live outside the world

Status: accepted

## Context

Players need to sign in, which means the system holds email addresses and
passwords. The world needs to identify who is acting, which means it holds
tokens and character rows. It is easy — and common — to let those two things be
the same thing: put the email on the character, key everything by it, and be
done.

That leaks. An email address is a real-world identifier attached to a real
person, and once it is a world fact it starts appearing in the places world
facts appear: in an event payload, in an observer view, in a debug response, in
whatever an external agent receives through the adapter. Nothing in the village
needs it, and any inhabitant who can see it has been given something about
another person that no in-world mechanism should provide.

## Decision

Accounts are not world objects. `accounts` and `sessions` are separate tables
handled entirely in `src/adapter/auth.ts`: an account has an email, a scrypt
hash with a per-account salt, and a locale. Password verification is constant
time and failure returns the same code whether the address is unknown or the
password is wrong.

The link into the world is one nullable column, `characters.account_id`, and it
points outward — from the world to the account, never the reverse. In-world a
person is only their nick, which is unique, at least two characters long, and
the only name any inhabitant ever sees. The email never appears in an event, a
memory, a perception, or any adapter response other than the account endpoints
that the account holder itself calls.

One session token does everything. It identifies the account, and an account has
at most one living body, so `resolveCharacter` maps token to account to
character; a direct `controller_token` on the character row serves as a fallback
for a headless client handed a body without an account.

## Consequences

The world can be dumped, inspected, replayed or handed to someone else without
carrying personal data with it. Everything outside `accounts` and `sessions` is
world state.

Nicks and accounts are separate namespaces. A nick collision is a world-level
error (`409 nick_taken`), and taking a second body is refused
(`409 already_embodied`) rather than silently creating one.

Anything that later wants per-player data — settings, a subscription, a history
across characters — belongs on the account side of the line, and must not be
allowed to become visible through perception.
