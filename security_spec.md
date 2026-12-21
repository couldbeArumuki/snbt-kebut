# Security Specification — SNBT Kebut (Firestore Rules)

## 1. Data Invariants
1. **PII Isolation**: `/leaderboard/{userId}` NEVER stores `email`, `phone`, `address`, or API keys. Authenticated email lives exclusively inside `/userPrivate/{userId}` (owner-only).
2. **Ownership Integrity**:
   - `/leaderboard/{userId}`, `/userBackups/{userId}`, and `/userPrivate/{userId}` require `userId == request.auth.uid` for writes, and `userId` + `createdAt` are immutable.
   - `/cheers/{cheerId}` requires `fromUserId == request.auth.uid` on create/update, `toUserId != request.auth.uid`, and the recipient must exist on `/leaderboard/{toUserId}` with `showOnLeaderboard == true`.
3. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
4. **No Blanket List Scraping**:
   - `/leaderboard` `allow list` explicitly checks `resource.data.showOnLeaderboard == true`.
   - `/userBackups` and `/userPrivate` forbid `allow list: if false`.
   - `/cheers` `allow list` explicitly checks `resource.data.toUserId == request.auth.uid || resource.data.fromUserId == request.auth.uid`.
5. **Strict Schema & Bounds**: Every string/number/list field is strictly typed, bounded, validated (`YYYY-MM-DD` date formats, `https://` photo URL, XP-to-level consistency, `longestStreak >= currentStreak`, `accuracyPercent == 0` when `totalQuestions == 0`), and checked with `hasAll`/`hasOnly` on create and `affectedKeys().hasOnly(...)` on update.

## 2. "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Shadow Field Injection on Leaderboard**: Create `/leaderboard/{uid}` with extra field `"isAdmin": true`.
2. **Identity Spoofing on Leaderboard**: Create `/leaderboard/{otherUid}` while signed in as `uid`.
3. **Fake Stats / Value Poisoning**: Update `/leaderboard/{uid}` with `"xp": 99999999` or `"totalCorrect": 500, "totalQuestions": 100`.
4. **Invalid Tier Enum**: Update `/leaderboard/{uid}` with `"highestTier": "dewa"`.
5. **Oversized Display Name**: Update `/leaderboard/{uid}` with `"displayName": "A".repeat(200)`.
6. **Client Timestamp Forgery**: Create `/leaderboard/{uid}` with `"createdAt": "2020-01-01T00:00:00Z"` instead of `request.time`.
7. **Unverified Email Write**: Create `/leaderboard/{uid}` with `email_verified: false`.
8. **Cross-User Private Read**: Read `/userPrivate/{otherUid}` or `/userBackups/{otherUid}` as `uid`.
9. **Private Collection Listing**: Run `list` query on `/userBackups` or `/userPrivate`.
10. **PII Leak into Public Leaderboard**: Create `/leaderboard/{uid}` containing `"email": "x@y.com"`.
11. **Cheer Spam / Hidden or Orphaned Recipient**: Create `/cheers/{uid}_ghost` with non-existent or opted-out `toUserId`, or self-cheer `toUserId == uid`.
12. **Cheer Eavesdropping / Tampering**: List `/cheers` without filtering by `toUserId == uid` or `fromUserId == uid`, or update another user's cheer message.

