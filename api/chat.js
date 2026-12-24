const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

const ALLOWED_MODELS = new Set([
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b'
]);

const MAX_BODY_BYTES = 4 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({
      error: { message: 'Method not allowed. Use POST.' }
    });
  }

  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    return res.status(503).json({
      error: { message: 'GROQ_API_KEY is not configured.' }
    });
  }

  let body = req.body;

  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({
        error: { message: 'Invalid JSON request.' }
      });
    }
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({
      error: { message: 'Invalid request body.' }
    });
  }

  if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BODY_BYTES) {
    return res.status(413).json({
      error: { message: 'Request too large. Reduce image size.' }
    });
  }

  const {
    model,
    messages,
    stream = false,
    temperature = 0.4,
    max_tokens = 1500
  } = body;

  if (!ALLOWED_MODELS.has(model)) {
    return res.status(400).json({
      error: { message: 'Unsupported AI model.' }
    });
  }

  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 20) {
    return res.status(400).json({
      error: { message: 'Invalid messages array.' }
    });
  }

  const validMessages = messages.every(message =>
    message &&
    ['system', 'user', 'assistant'].includes(message.role) &&
    (typeof message.content === 'string' || Array.isArray(message.content))
  );

  if (!validMessages) {
    return res.status(400).json({
      error: { message: 'Invalid message format.' }
    });
  }

  const controller = new AbortController();

  req.on('aborted', () => controller.abort());
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });

  try {
    const response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages,
        stream: Boolean(stream),
        temperature: Math.min(2, Math.max(0, Number(temperature) || 0.4)),
        max_tokens: Math.min(4096, Math.max(1, Number(max_tokens) || 1500))
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      const error = await response.text();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(response.status).send(error);
    }

    if (stream && response.body) {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      for await (const chunk of response.body) {
        if (res.destroyed) break;

        if (!res.write(Buffer.from(chunk))) {
          await new Promise(resolve => res.once('drain', resolve));
        }
      }

      if (!res.destroyed) res.end();
      return;
    }

    const result = await response.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(result);

  } catch (error) {
    if (error?.name === 'AbortError') return;

    console.error('Groq API error:', error);

    if (!res.headersSent) {
      return res.status(502).json({
        error: {
          message: 'AI provider connection failed. Please try again.'
        }
      });
    }

    if (!res.destroyed) res.end();
  }
}
