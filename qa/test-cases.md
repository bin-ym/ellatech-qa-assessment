# Test Cases — Transactions Module

Module under test: `POST /transactions`, `GET /transactions`, `GET /transactions/:id`
Derived from observed acceptance criteria: a transaction represents a purchase of a
product by a user, which should validate references, validate quantity, and adjust
product stock accordingly.

| ID | Title | Type | Steps | Payload | Expected Result | Actual Result | Status |
|----|-------|------|-------|---------|------------------|----------------|--------|
| TC-01 | Create valid transaction | Positive | POST /transactions with existing user, existing product, valid quantity within stock | `{ "userId": 1, "productId": 2, "quantity": 30 }` | 201 Created, transaction saved, product stock decreases by 30 | 201 Created, stock correctly decreases by 30 | Pass |
| TC-02 | Reject transaction with non-existent userId | Negative | POST /transactions with invalid userId | `{ "userId": 9999, "productId": 2, "quantity": 1 }` | 404 Not Found, "User with ID 9999 not found" | 404 Not Found, correct message | Pass |
| TC-03 | Reject transaction with non-existent productId | Negative | POST /transactions with invalid productId | `{ "userId": 1, "productId": 9999, "quantity": 1 }` | 404 Not Found, "Product with ID 9999 not found" | 404 Not Found, correct message | Pass |
| TC-04 | Reject transaction exceeding available stock | Edge | POST /transactions with quantity greater than current stock | `{ "userId": 1, "productId": 2, "quantity": 99999 }` | 409 Conflict, message indicating quantity exceeds stock | 409 Conflict, "Requested quantity (99999) exceeds available stock (130)" | Pass |
| TC-05 | Reject non-integer quantity | Negative | POST /transactions with decimal quantity | `{ "userId": 1, "productId": 2, "quantity": 1.5 }` | 400 Bad Request, "quantity must be an integer number" | 400 Bad Request, correct message | Pass |
| TC-06 | Reject negative quantity | Negative | POST /transactions with negative quantity | `{ "userId": 1, "productId": 2, "quantity": -5 }` | 400 Bad Request, "quantity must not be less than 1" | 400 Bad Request, correct message | Pass |
| TC-07 | Reject zero quantity | Edge | POST /transactions with quantity: 0 | `{ "userId": 1, "productId": 2, "quantity": 0 }` | 400 Bad Request, "quantity must not be less than 1" | 400 Bad Request, correct message | Pass |
| TC-08 | Reject missing userId | Negative | POST /transactions without userId field | `{ "productId": 2, "quantity": 5 }` | 400 Bad Request, "userId must be an integer number" | 400 Bad Request, correct message | Pass |
| TC-09 | Reject missing productId | Negative | POST /transactions without productId field | `{ "userId": 1, "quantity": 5 }` | 400 Bad Request, "productId must be an integer number" | 400 Bad Request, correct message | Pass |
| TC-10 | Accept userId as numeric string (type coercion) | Edge | POST /transactions with userId as a string | `{ "userId": "1", "productId": 2, "quantity": 5 }` | Documented — either rejected or coerced | 201 Created, string coerced to number | Pass (see OBS-001) |
| TC-11 | Retrieve transaction by valid ID | Positive | GET /transactions/:id with existing transaction | `GET /transactions/3` | 200 OK, full transaction object with nested user + product | 200 OK, correct object returned | Pass |

## Notes

- TC-01 was originally a fail due to BUG-002 (stock incrementing instead of
  decrementing). Retested after the fix (`product.quantity -= dto.quantity` in
  `TransactionsService.create()`) — now passes. See `BUGS.md` and
  `transactions.service.spec.ts` for full before/after evidence.
- TC-10 is not a functional defect — see OBS-001 in `BUGS.md`.
- No `DELETE /transactions` or `PUT /transactions/:id` endpoint exists — transactions
  appear to be treated as immutable records. Not tested further, out of scope for
  this module's current API surface.

---

# Test Cases — Users Module

Module under test: `POST /users`, `GET /users`, `GET /users/:id`, `PUT /users/:id`
Derived from observed acceptance criteria: each user has a unique name and a unique,
valid email; users can be created, listed, retrieved by ID, and updated.

| ID | Title | Type | Steps | Payload | Expected Result | Actual Result | Status |
|----|-------|------|-------|---------|------------------|----------------|--------|
| TC-01 | Create valid user | Positive | POST /users with valid name and email | `{ "name": "ym", "email": "ym@gmail.com" }` | 201 Created, user saved with generated id, createdAt, updatedAt | 201 Created, correct object returned | Pass |
| TC-02 | Reject duplicate email on create | Negative | POST /users twice with the same email | `{ "name": "yo", "email": "ym@gmail.com" }` | 409 Conflict, "Email already exists" | 409 Conflict, correct message | Pass |
| TC-03 | Reject missing name | Negative | POST /users without name field | `{ "email": "valid@test.com" }` | 400 Bad Request, "Name is required" | 400 Bad Request, correct message | Pass |
| TC-04 | Reject invalid email format | Negative | POST /users with malformed email | `{ "name": "test", "email": "not-an-email" }` | 400 Bad Request, invalid email format | 400 Bad Request, "Email must be a valid email address" | Pass |
| TC-05 | Retrieve user by valid ID | Positive | GET /users/:id with existing user | `GET /users/1` | 200 OK, user object with relations (transactions) | 200 OK, correct object returned | Pass |
| TC-06 | Retrieve non-existent user | Negative | GET /users/:id with an ID that doesn't exist | `GET /users/999999` | 404 Not Found, "User with ID 999999 not found" | 404 Not Found, correct message | Pass |
| TC-07 | Update non-existent user | Negative | PUT /users/:id with an ID that doesn't exist | `PUT /users/999999` with valid body | 404 Not Found, "User with ID 999999 not found" | 404 Not Found, correct message | Pass |
| TC-08 | Reject duplicate email on update | Negative | PUT /users/:id changing email to one already used by another user | `PUT /users/1` with an email belonging to another existing user | 409 Conflict, "Email already exists" | 409 Conflict, correct message | Pass |
| TC-09 | List all users | Positive | GET /users | n/a | 200 OK, array of all users with relations | 200 OK, correct array with nested transactions | Pass |

## Notes
- TC-02 and TC-04 originally failed pre-fix (BUG-001, BUG-004 respectively); both
  now pass after fixes were applied. See `BUGS.md` for before/after evidence.
- User `id: 3` (`email: "not-an-email"`) remains in the dev database as leftover
  test data created before the BUG-004 fix was applied. Not indicative of a current
  defect — noted here for transparency since it may appear anomalous in `GET /users`
  responses during review.