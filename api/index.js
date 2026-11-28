// Vercel serverless entry: every /api/* request (and /healthz) is rewritten here by vercel.json.
// Static files in public/ are served by Vercel directly. Locally, server/index.js does both.
import { handleApi } from '../server/api.js';

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }
  return handleApi(req, res, url);
}
