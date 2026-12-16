# Security report — example deliverable (fictional)

**Severity:** High
**Component:** `GET /api/documents/:id`

The handler returns any document by id without checking that the caller
owns it (IDOR). Any authenticated user can read other users' documents by
enumerating ids.

## Proof of concept
1. Register user A, create document, note its id.
2. Register user B, request `GET /api/documents/<A's id>` with B's token.
3. Response: 200 with A's document body. Expected: 403/404.

## Recommendation
Scope the query by owner: `findOne({ _id: id, ownerId: caller.id })` and
return 404 when absent. Add a regression test with two users.
