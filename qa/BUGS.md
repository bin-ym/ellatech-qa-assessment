## BUG-001: POST /users returns fake "success" response instead of a conflict error on duplicate email

**Severity:** High

**Module:** Users

**Endpoint:** `POST /users`

**Steps to Reproduce:**
1. Send `POST /users` with a valid payload, e.g.:
```json
   { "name": "John Doe", "email": "john@example.com" }
```
   → Confirm this succeeds (201 Created, real user saved).
2. Send the exact same `POST /users` request again with the same email.

**Expected Result:**
The API should reject the duplicate with a `409 Conflict` (as `email` has a unique constraint on the `user` table), similar to how `PATCH /users/:id` already handles this case (`ConflictException('Email already exists')` in `UsersService.update`).

**Actual Result:**
The API responds with:
- `statusCode: 201`
- `message: "User created successfully"`
- `data: { id: 0, transactions: [], name: "John Doe", email: "john@example.com" }`

No new row is created in the database, and `id: 0` is not a real user — the response fabricates a fake success payload instead of surfacing the failure.

**Root Cause (from code review):**
In `src/users/users.service.ts`, `UsersService.create()` catches `QueryFailedError` with Postgres code `23505` (unique violation) and, instead of throwing a conflict error, returns a hardcoded fake object cast as `User`:
```ts
data: { ...dto, id: 0, transactions: [] } as User,
```
This also causes a TypeScript compile error (`TS2352`) since the fabricated object is missing `createdAt`/`updatedAt`, which a real `User` entity always has — meaning this code path likely never worked correctly to begin with and would fail to even build under stricter type-checking.

**Suggested Fix:**
Mirror the pattern already used correctly in `update()`: throw `ConflictException('Email already exists')` instead of returning a synthetic success response.

**Impact:**
Client applications relying on this endpoint would believe a duplicate signup succeeded, potentially causing silent data integrity issues (e.g. a UI showing "Account created" and redirecting to a dashboard for a user ID that doesn't exist).

## BUG-002: Product stock increases on transaction instead of decreasing

**Severity:** Critical

**Module:** Transactions / Products

**Endpoint:** `POST /transactions`

**Steps to Reproduce:**
1. `POST /products`:
```json
   { "name": "test-widget", "price": 10, "quantity": 100, "status": "FOR_SALE" }
```
   → Product created with `id: 2`, `quantity: 100`.
2. `GET /products/2` → confirms `quantity: 100`.
3. `POST /transactions`:
```json
   { "userId": 1, "productId": 2, "quantity": 30 }
```
4. `GET /products/2` again.

**Expected Result:**
A transaction represents a purchase — buying 30 units should *decrease* available stock by 30: `100 - 30 = 70`.

**Actual Result:**
Stock is **increased** by the transaction quantity: `100 + 30 = 130`.

**Evidence:**
```json
{
  "id": 2,
  "name": "test-widget",
  "quantity": 130,
  "transactions": [{ "id": 4, "quantity": 30, ... }]
}
```

**Impact:**
This inverts core business logic for an e-commerce system. Stock never depletes on purchase — it grows — meaning products could never legitimately go `OUT_OF_STOCK` through normal transactions, and reported inventory would be permanently inflated. This is a critical-severity logic bug, not a cosmetic one.

**Suggested Fix:**
In the transaction creation logic, subtract `dto.quantity` from the product's `quantity` instead of adding it (likely an inverted `+`/`-` or a missing negation in `TransactionsService`).

## OBS-001: userId accepts numeric strings despite "must be an integer" validation message

**Severity:** Low / Informational

**Endpoint:** POST /transactions

**Detail:** Sending `"userId": "1"` (string) succeeds (201), while other tests show
the API does enforce `userId must be an integer number` when the field is missing
or the wrong type entirely (e.g. a boolean). This is likely due to NestJS's
ValidationPipe running with `transform: true`, which coerces numeric strings to
numbers before validation. Not necessarily a bug, but worth flagging as a minor
inconsistency between validation error messaging and actual accepted input types.

## BUG-003: Product price accepts negative values

**Severity:** Medium

**Module:** Products

**Endpoint:** `POST /products`

**Steps to Reproduce:**
POST with:
```json
{ "name": "x", "price": -10, "quantity": 5, "status": "FOR_SALE" }
```

**Expected Result:**
Request should be rejected (400 Bad Request) — price cannot be negative in a
real product catalog.

**Actual Result:**
201 Created — product saved successfully with `price: -10`.

**Evidence:**
```json
{
  "id": 3,
  "name": "x",
  "price": -10,
  "quantity": 5,
  "status": "FOR_SALE"
}
```

**Suggested Fix:**
Add a `@Min(0)` or `@IsPositive()` class-validator decorator to the `price` field
in `CreateProductDto` (or equivalent update DTO).

**Note:** This is inconsistent with `quantity`, which correctly rejects negative
values (`"quantity must not be less than 1"`), suggesting price validation was
simply missed rather than intentionally omitted.

**Status:** Fixed

**Fix Applied:** Added `@Min(0)` decorator to the `price` field in
`CreateProductDto` (src/products/dto/create-product.dto.ts).

**Verified via:** Retested POST /products with `price: -10` — now correctly
returns 400 Bad Request, "price must not be less than 0".

## BUG-004: User email accepts invalid format (no format validation)

**Severity:** Medium

**Module:** Users

**Endpoint:** `POST /users`

**Steps to Reproduce:**
POST with:
```json
{ "name": "test", "email": "not-an-email" }
```

**Expected Result:**
Request should be rejected with 400 Bad Request — "not-an-email" is not a valid
email address.

**Actual Result:**
201 Created — user saved with the malformed email as-is.

**Evidence:**
```json
{
  "id": 3,
  "name": "test",
  "email": "not-an-email"
}
```

**Suggested Fix:**
Add an `@IsEmail()` class-validator decorator to the `email` field in
`CreateUserDto` (currently likely only has `@IsString()` / `@IsNotEmpty()`).

**Impact:**
Invalid emails could be stored, breaking any downstream feature relying on valid
email addresses (password resets, notifications, etc.).

**Status:** Fixed

**Fix Applied:** Added `@IsEmail()` decorator to the `email` field in
`CreateUserDto` (src/users/dto/create-user.dto.ts).

**Verified via:** Retested POST /users with `email: "not-an-email"` — now
correctly returns 400 Bad Request, "Email must be a valid email address".

## BUG-005: Auto-run migrations never execute in the containerized app (wrong glob path)

**Severity:** Critical

**Module:** Infrastructure / Database

**Component:** `src/app.module.ts`, Docker deployment only

**Steps to Reproduce:**
1. `docker compose up -d --build` (full stack, app + DB in containers).
2. `GET /health` → returns `200`, `"database": "connected"`.
3. `GET /users` (or any endpoint hitting the DB).

**Expected Result:**
Since `TypeOrmModule.forRoot()` is configured with `migrationsRun: true`,
migrations should run automatically on app startup, creating the `user`,
`product`, and `transaction` tables before the app starts serving requests.

**Actual Result:**
`500 Internal Server Error`, `"relation \"user\" does not exist"`. The app
starts successfully and reports a healthy DB *connection*, but no tables
exist — migrations silently ran against zero files.

**Root Cause:**
`app.module.ts` configures:
```ts
migrations: ['dist/migrations/*.js'],
```
But the compiled build output actually places migrations at
`dist/src/migrations/*.js` (matching `dist/src/main.js`, since
`tsconfig.build.json` preserves the `src/` folder structure in `dist/`).
The glob pattern silently matches zero files — TypeORM does not error when a
migrations glob finds nothing, it just runs no migrations, so the app boots
"successfully" with an empty, unusable database.

This bug **only manifests in the Docker/containerized deployment path**.
Local development (`npm run start:dev`) is unaffected because migrations are
run manually via `npm run migration:run`, which uses `data-source.ts` — a
completely separate config that correctly points at `src/migrations/*.ts`
via ts-node.

**Evidence:**
```
$ docker exec -it shop-api sh -c "ls dist/migrations; ls dist/src/migrations"
ls: dist/migrations: No such file or directory
1785764226097-migration.js
```
**Suggested Fix:**
```ts
migrations: ['dist/src/migrations/*.js'],
```

**Verified via:** Rebuilt (`docker compose down -v && docker compose up -d
--build`) and retested — `GET /users` now returns `200` with correct data
after creating a user, confirming tables are created on container startup.

**Impact:** Without this fix, every fresh deployment of the containerized app
(new environment, CI, someone else cloning the repo) would silently start
with zero database schema and fail on the very first real request — a
release-blocking bug that gives no clear error at startup to explain why.