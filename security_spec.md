# SeedShelf Firestore Security Specification

## 1. Data Invariants
1. Public display profiles (`/usersPublic/{userId}`) never contain emails or PII; private profiles (`/usersPrivate/{userId}`) are readable only by the owning verified user or an admin.
2. Users cannot self-assign admin privileges (`role` in `/usersPrivate/{userId}` is strictly `'member'`; `/admins/{userId}` writes are admin-only).
3. Subcollections `/usersPrivate/{userId}/history` and `/usersPrivate/{userId}/saved` enforce the Master Gate (`exists(/usersPrivate/{userId})`) and `userId == request.auth.uid`.
4. Shared torrent records (`/torrents/{torrentId}`) enforce `ownerId == request.auth.uid`, valid hex infohash (`40..64` chars), bounded trackers array (`<= 20`), initial `reports == 0` and `downloads == 0`, and unapproved records are only readable by owner or admin.
5. Takedown reports (`/takedowns/{reportId}`) lock initial `status == 'open'`, `reporterId == request.auth.uid`, and once marked `'handled'` cannot transition back except by admin.
6. Every timestamp (`createdAt`, `updatedAt`) equals `request.time` on creation and `createdAt` is immutable on update.

## 2. Dirty Dozen Malicious Payloads
1. **Unverified email write**: `request.auth.token.email_verified == false` attempting to create `/usersPrivate/{uid}` -> DENIED.
2. **Self-assigned admin role**: creating `/usersPrivate/{uid}` with `role: "admin"` -> DENIED.
3. **Spoofed admin email without verification**: `email: "zezayiexeviour83@gmail.com"`, `email_verified: false` reading `/takedowns` -> DENIED.
4. **Shadow/ghost field injection**: creating `/torrents/{id}` with extra field `isOfficial: true` -> DENIED.
5. **Identity spoofing**: creating `/torrents/{id}` with `ownerId: "victimUid"` -> DENIED.
6. **ID poisoning**: creating `/torrents/abc$bad` or 300-char ID -> DENIED.
7. **Tracker array flooding**: creating `/torrents/{id}` with 25 tracker entries or non-string first element -> DENIED.
8. **PII leak across users**: signed-in user reading `/usersPrivate/otherUid` -> DENIED.
9. **Unauthorized query scraping**: listing `/torrents` without `approved == true` or `ownerId == request.auth.uid` filter -> DENIED.
10. **Client-forged timestamp**: creating `/usersPrivate/{uid}/history/{id}` with backdated `createdAt` != `request.time` -> DENIED.
11. **Non-owner edit / state bypass**: non-admin changing `/torrents/{id}` `approved` from `false` to `true` -> DENIED.
12. **Terminal state tampering**: non-admin updating a `'handled'` takedown report -> DENIED.
