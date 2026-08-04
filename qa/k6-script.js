import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// ---------------------------------------------------------------------------
// Scenario: Load test GET /products
//
// Why this endpoint: it's read-only (no side effects), so it can be hammered
// repeatedly without polluting the database with thousands of created rows
// the way POST /products or POST /transactions would. It's also a realistic
// choice — a product listing endpoint is typically one of the highest-traffic
// routes in an e-commerce API (browsing happens far more often than buying).
//
// Assumptions:
//   - The API is running locally at http://localhost:4000 (override via
//     the API_URL environment variable, see below).
//   - The `product` table has at least a few rows seeded before running this
//     script (via prior POST /products calls or migrations), so the endpoint
//     returns realistic non-empty payloads rather than an empty array.
//   - No authentication is required (confirmed during manual/exploratory
//     testing — none of the endpoints in this API require an auth header).
// ---------------------------------------------------------------------------

const BASE_URL = __ENV.API_URL || 'http://localhost:4000';

// Custom metrics for clearer reporting alongside k6's built-ins
const errorRate = new Rate('errors');
const getProductsDuration = new Trend('get_products_duration');

export const options = {
  scenarios: {
    ramping_load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 10 },  // ramp up to 10 concurrent users
        { duration: '40s', target: 10 },  // hold at 10 for steady-state
        { duration: '20s', target: 50 },  // spike up to 50 concurrent users
        { duration: '30s', target: 50 },  // hold at 50
        { duration: '20s', target: 0 },   // ramp down
      ],
    },
  },
  thresholds: {
    // 95% of requests should complete under 300ms; fail the test run if not
    http_req_duration: ['p(95)<300'],
    // Error rate (non-2xx / failed checks) should stay under 1%
    errors: ['rate<0.01'],
    // At least 99% of HTTP requests should not fail outright (network/5xx)
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  const res = http.get(`${BASE_URL}/products`);

  getProductsDuration.add(res.timings.duration);

  const ok = check(res, {
    'status is 200': (r) => r.status === 200,
    'response has data array': (r) => {
      try {
        const body = JSON.parse(r.body);
        return Array.isArray(body.data);
      } catch {
        return false;
      }
    },
    'response time < 500ms': (r) => r.timings.duration < 500,
  });

  errorRate.add(!ok);

  // Small pause between requests per virtual user, simulating realistic
  // browsing behavior rather than an unrealistic tight request loop
  sleep(1);
}

export function handleSummary(data) {
  return {
    stdout: JSON.stringify(data, null, 2),
  };
}