export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Handle CORS preflight bila diperlukan
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

    // Proxy API ke Google Apps Script
    if (url.pathname === '/api/gas') {
      if (request.method !== 'POST') {
        return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
      }

      const gasUrl = env.GAS_EXEC_URL;
      if (!gasUrl) {
        return jsonResponse({ ok: false, error: 'MISSING_GAS_EXEC_URL' }, 500);
      }

      let payload;
      try {
        payload = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'INVALID_JSON_BODY' }, 400);
      }

      try {
        const gasRes = await fetch(gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          redirect: 'follow',
        });

        const rawText = await gasRes.text();
        let data;
        try {
          data = JSON.parse(rawText);
        } catch {
          return jsonResponse(
            {
              ok: false,
              error: 'INVALID_GAS_RESPONSE',
              status: gasRes.status,
              detail: rawText.slice(0, 300),
            },
            502
          );
        }

        return jsonResponse(data, gasRes.ok ? 200 : gasRes.status);
      } catch (err) {
        return jsonResponse(
          { ok: false, error: 'PROXY_FETCH_FAILED', detail: String(err) },
          502
        );
      }
    }

    // Serve static assets (jika memakai Workers Assets)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(),
    },
  });
}