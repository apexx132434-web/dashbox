export const config = { runtime: 'edge' };

export default async function handler(req) {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const body = await req.json();
  const groqEndpoint = 'https://api' + '.groq' + '.com/openai/v1/chat/completions';

  const callGroq = (payload) =>
    fetch(groqEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

  let groqRes = await callGroq(body);

  if (groqRes.status === 429 && body.model === 'llama-3.3-70b-versatile') {
    groqRes = await callGroq({ ...body, model: 'llama-3.1-8b-instant' });
  }

  return new Response(groqRes.body, {
    status: groqRes.status,
    headers: {
      'Content-Type': body.stream ? 'text/event-stream' : 'application/json',
    },
  });
}
