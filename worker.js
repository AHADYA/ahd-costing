const GAS_EXEC_URL =
  'https://script.google.com/macros/s/AKfycbyxt1DrQki0jolJRRRp0MnvuCf57da_ZK4387N4CvM3AvUPjb6sbFKRHwYGDb0yEOl3cA/exec';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const gasUrl = (env && env.GAS_EXEC_URL) || GAS_EXEC_URL;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    // Tetap sediakan jalur proxy /api/gas
    if (url.pathname === '/api/gas') {
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ ok: false, message: 'Method not allowed' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      const bodyText = await request.text();
      const upstream = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyText,
        redirect: 'follow',
      });
      const rawText = await upstream.text();
      return new Response(rawText, {
        status: upstream.status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    // Tampilkan Web App Apps Script full-screen di dalam domain Cloudflare
    const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>AHD Costing — PT Ahadya Group Indonesia</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #090D16; }
    iframe {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
      background: #ffffff;
    }
  </style>
</head>
<body>
  <iframe
    src="${gasUrl}"
    allow="clipboard-read; clipboard-write; fullscreen"
    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
  ></iframe>
</body>
</html>`;

    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  },
};