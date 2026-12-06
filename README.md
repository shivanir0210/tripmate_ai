# TripMate AI

A travel-planning workspace for groups, built with React, Vite, Tailwind CSS, Spring Boot, Spring Security/JWT, Spring Data JPA and PostgreSQL. The frontend works on its own with local demo data; the API adds persistent accounts, trips, members, expenses, sample nearby places and an optional OpenAI-compatible chat integration.

## What works

- Responsive overview with trips, budget/spending visualizations, recent expenses, nearby recommendations and a locally persisted packing checklist.
- Create and remove trips; record expenses with equal, custom-amount or percentage splits; review per-member balances and optimized settlements; and manage UPI, phone and QR payment details. The local demo supports payer-paid and recipient-confirmed settlement statuses, but does not transfer money. Demo data and interactions persist in browser local storage.
- Trip cards, itinerary day navigation and activity check-offs, place search/save, and an AI-planner conversation with a useful offline demo response.
- REST API for registration/login (BCrypt + stateless JWT), profile management, trip CRUD and invitations, expense CRUD with basic custom-split validation, sample nearby-place search, and a configurable LLM chat endpoint.
- Razorpay Standard Checkout Test Mode order creation, signature verification, payment attempt status/history, and settlement-card checkout actions.
- PostgreSQL development container and configurable service credentials.

## Run the frontend

```powershell
npm install
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`). You can use the dashboard without starting the API.

## Run the API and PostgreSQL

In another terminal:

```powershell
docker compose up -d postgres
cd backend
mvn spring-boot:run
```

The local PostgreSQL container defaults to the `tripmate` database/user/password. Override `DATABASE_NAME`, `DATABASE_USERNAME`, and `DATABASE_PASSWORD` in the environment before running Compose if needed; if you change the database name, make `DATABASE_URL` point to that same database. Set the Razorpay Test Mode variables shown below before starting the API. The API listens on `http://localhost:8080`. Register with `POST /api/auth/register`, then send the returned token as `Authorization: Bearer <token>`. For example:

```json
{
  "displayName": "Alex Morgan",
  "email": "alex@example.com",
  "password": "a-long-demo-password"
}
```

Available routes: `POST /api/auth/register`, `POST /api/auth/login`, `GET/PUT /api/auth/me`, `GET/POST /api/trips`, `PUT/DELETE /api/trips/{id}`, `POST /api/trips/{id}/members`, `GET/POST /api/trips/{tripId}/expenses`, `DELETE /api/trips/{tripId}/expenses/{expenseId}`, `POST /api/payments/orders`, `POST /api/payments/verify`, `POST /api/payments/{paymentId}/failure`, `POST /api/payments/{paymentId}/cancel`, `GET /api/payments?tripReference={id}`, `GET /api/places`, and `POST /api/ai/chat`.

## Razorpay Test Mode

Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in the backend process environment using credentials from your Razorpay Test Mode dashboard. The backend refuses to start the payment gateway if credentials are missing or the Key ID does not have the `rzp_test_` prefix. Keep the Key Secret out of source control and frontend configuration; Checkout receives only the Key ID and a server-created order. If a previously committed Test Mode secret was used, rotate it in the Razorpay dashboard.

For a local PowerShell session, set them before starting the API:

```powershell
$env:RAZORPAY_KEY_ID = "rzp_test_your_key_id"
$env:RAZORPAY_KEY_SECRET = "your_test_key_secret"
```

Payment endpoints require the JWT bearer token:

- `POST /api/payments/orders` creates an order and stores a `CREATING`/`PENDING` payment attempt.
- `POST /api/payments/verify` verifies `HMAC-SHA256(order_id + "|" + payment_id)` using the server-side Key Secret, and only then changes the record to `PAID`.
- `POST /api/payments/{paymentId}/failure` and `POST /api/payments/{paymentId}/cancel` store failed/cancelled attempts.
- `GET /api/payments?tripReference={id}` lists the signed-in payer's payment attempts for a trip.

To try Checkout, start the API and frontend, sign in through Settings, then choose a pending settlement and click **Pay with Razorpay**. Use Razorpay Test Mode payment details from the Razorpay Dashboard; do not use real card details. Closing Checkout leaves the settlement unpaid, a failed attempt can be retried, and successful Checkout only changes the local settlement after the API confirms the signature.

Important integration boundary: the current expense/settlement demo stores trips, split data, and settlement calculations in browser local storage. The new payment attempt is persisted in PostgreSQL, but the backend cannot independently recompute or authorize the local settlement amount or map demo member IDs to API trip members. It validates amount precision/range and builds the order on the server, but a production deployment must first move the ledger and member identity mapping to the API before treating the payment as authoritative settlement of a server-calculated debt. The existing local calculations are intentionally unchanged.

## Configuration

The defaults in `backend/src/main/resources/application.yml` are for local development only. Set `DATABASE_URL`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and a strong random `JWT_SECRET` before deployment. `JWT_SECRET` must be at least 32 bytes. Set `OPENAI_API_KEY`, and optionally `OPENAI_BASE_URL` and `OPENAI_MODEL`, to enable the OpenAI-compatible chat completion integration. Without a key, the API responds using its built-in demo assistant. External map, OCR, weather, attractions and booking providers are not configured; nearby places and itinerary weather are clearly sample/demo content.

## Notes

The initial dashboard content intentionally runs as a standalone demo and stores its own state in local storage. Expense currency is inferred from the trip destination; optional INR figures use indicative, static conversion rates and are not live exchange quotes. API integration is available separately under `/api`; connect the frontend to an account/API when moving from demo mode to a deployed multi-user product. For production, also configure database migrations, email invitation delivery, provider-backed weather/maps/OCR, monitoring and a frontend authentication flow.
