// Read-only load test for the SentinelCVE backend (no POST requests).
// Usage: BASE_URL=http://127.0.0.1:5173 k6 run scripts/loadtest/k6-read.js
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:5173';
const MAX_VUS = parseInt(__ENV.MAX_VUS || '10', 10);

export const options = {
  stages: [
    { duration: '30s', target: Math.ceil(MAX_VUS / 2) },
    { duration: '1m', target: Math.ceil(MAX_VUS / 2) },
    { duration: '30s', target: MAX_VUS },
    { duration: '1m', target: MAX_VUS },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000'],
  },
};

const PATHS = [
  '/api/health',
  '/api/projects',
  '/api/cves',
  '/api/products',
  '/api/alerts',
  '/api/tickets',
  '/api/logs',
];

export default function () {
  for (const p of PATHS) {
    const res = http.get(`${BASE}${p}`, { tags: { endpoint: p } });
    check(res, { [`${p} 200`]: (r) => r.status === 200 });
    sleep(0.2);
  }
  sleep(1);
}
