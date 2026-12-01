# Security Specification — Techne Retail Inventory & POS

## 1. Data Invariants
1. **Identity & Email Verification**: Every read/write requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Privilege Isolation (No Self-Promotion)**: Only the bootstrapped Owner (`uzorbenny51@gmail.com`) or an existing active `owner` in `/staff/{uid}` can assign or modify `role` (`owner`, `manager`, `associate`), `assignedStoreIds`, or `active: true`. Unprivileged users creating their own `/staff/{uid}` document can ONLY register with `role == 'associate'`, `active == false`, and `assignedStoreIds == []`.
3. **PII Isolation**: `/staff/{uid}` contains employee email addresses; `get` and `list` on `/staff/{uid}` are restricted strictly to the document owner (`uid == request.auth.uid`) or an active `owner`. Sales associates and managers cannot enumerate other staff emails.
4. **Store Access Control**: Managers and Sales Associates can only list/get/mutate `inventory` and `transactions` for stores included in their `assignedStoreIds` (unless they are `owner`, who has access across all stores).
5. **Immutable Financial & Stock Ledger**: `/transactions/{txId}` records are append-only (`update` and `delete` denied for associates/managers; `delete` only for `owner` during backup restore cleanup, `update` always denied to preserve audit integrity). `performedByUid` MUST equal `request.auth.uid`.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` fields MUST equal `request.time`.
7. **Referential Integrity**: Creating an `InventoryItem` requires both `storeId` in `/stores` and `productId` in `/products` to exist (using `exists()` or `existsAfter()` for atomic batch creation). Creating a `StockTransaction` requires `storeId` in `/stores` and `productId` in `/products` to exist.
8. **Cloud Backup Integrity**: `/backups/{backupId}` and `/backups/{backupId}/records/{recordId}` can only be created/read by `owner` or active `manager`, and `records` enforce Master Gate lookup on parent `/backups/{backupId}`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Promotion on Sign-Up**: Unprivileged user creates `/staff/{uid}` with `{ role: "owner", active: true }`.
2. **Role Escalation Update**: Sales Associate updates own `/staff/{uid}` to `{ role: "manager" }` or `{ assignedStoreIds: ["store_1"] }`.
3. **Email Spoofing**: Request with `email == "uzorbenny51@gmail.com"` but `email_verified == false`.
4. **Shadow Field Injection**: Manager creates `/products/{id}` with all valid fields plus `{ isVerified: true }`.
5. **PII Scraping**: Sales Associate calls `list` on `/staff` to scrape colleague emails.
6. **Cross-Store Inventory Tampering**: Sales Associate assigned only to `store_dt` updates `inventory` for `store_ws`.
7. **Associate Price/Cost Manipulation**: Sales Associate updates `costPrice` or `sellingPrice` on `/inventory/{id}` instead of only `quantity`, `updatedByUid`, `updatedAt`.
8. **Transaction Identity Spoofing**: Associate creates `/transactions/{id}` with `performedByUid: "other_uid"`.
9. **Ledger Tampering**: Manager attempts `update` on an existing `/transactions/{id}` to alter `totalAmount`.
10. **Negative Quantity / Poisoning**: User creates `/transactions/{id}` with `quantity: -5` or `quantity: 0`.
11. **ID Poisoning**: User writes `/products/invalid$id@with!chars` or a 500-character ID.
12. **Client Timestamp Spoofing**: User creates `/transactions/{id}` with a backdated `createdAt` (`!= request.time`).
