import { expect, spyOn, test } from 'bun:test';

import { OpenRouterModelDirectory } from './openrouter-model-directory.ts';

test('with no list yet, a failed load fails the next lookups at once instead of asking OpenRouter again', async () => {
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(
    (async () => new Response('down', { status: 503 })) as unknown as typeof fetch,
  );
  try {
    const directory = new OpenRouterModelDirectory();
    await expect(directory.list()).rejects.toThrow('OpenRouter answered 503 for its models.');
    await expect(directory.list()).rejects.toThrow('OpenRouter answered 503 for its models.');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  } finally {
    fetchSpy.mockRestore();
  }
});
