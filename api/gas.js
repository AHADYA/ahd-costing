export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
  }

  const gasUrl = process.env.GAS_EXEC_URL;
  if (!gasUrl) {
    return res.status(500).json({ ok: false, error: 'MISSING_GAS_EXEC_URL' });
  }

  try {
    const gasRes = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body || {}),
      redirect: 'follow',
    });

    const rawText = await gasRes.text();
    try {
      const data = JSON.parse(rawText);
      return res.status(gasRes.ok ? 200 : gasRes.status).json(data);
    } catch {
      return res.status(502).json({ ok: false, error: 'INVALID_GAS_RESPONSE', detail: rawText.slice(0, 300) });
    }
  } catch (err) {
    return res.status(502).json({ ok: false, error: 'PROXY_FETCH_FAILED', detail: String(err) });
  }
}
