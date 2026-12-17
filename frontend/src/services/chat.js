export async function readChat(response, onText) {
  const errors = {
    400: 'Check the message and video details.',
    401: 'Your session has expired. Please sign in again.',
    404: 'Chat session or API route unavailable.',
    413: 'The message or transcript is too large.',
    429: 'Too many requests. Please wait before trying again.',
    503: 'Service unavailable. Please retry shortly.',
  };
  if (!response.ok) throw new Error(errors[response.status] || 'Server responded with status ' + response.status);
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream'))
    throw new Error('Unexpected response from the chat API.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error('The answer stream closed before completion.');
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop();
      for (const frame of frames) {
        if (!frame.startsWith('data:')) continue;
        let event;
        try {
          event = JSON.parse(frame.slice(5));
        } catch {
          throw new Error('Invalid data in the answer stream.');
        }
        if (event.error) throw new Error(event.error);
        if (typeof event.text === 'string') onText(event.text);
        if (event.done && event.threadId) return event.threadId;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
