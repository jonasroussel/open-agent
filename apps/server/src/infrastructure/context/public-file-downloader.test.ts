import { afterEach, describe, expect, spyOn, test } from 'bun:test';

import { MAX_FILE_BYTES } from '@open-agent/shared';

import { PublicFileDownloader } from './public-file-downloader.ts';

const download = (url: string) => new PublicFileDownloader().download(url, new AbortController().signal);

/** A public address written as an IP, so no DNS lookup happens. */
const HOST = 'http://93.184.216.34';
let restore: (() => void) | null = null;

/** The web answers each request with what `answer` gives for its address. */
function serve(answer: (url: string) => Response) {
  restore?.();
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (input: URL | string) =>
    answer(String(input))) as unknown as typeof fetch);
  restore = () => fetchSpy.mockRestore();
  return fetchSpy;
}

afterEach(() => {
  restore?.();
  restore = null;
});

/** `count` chunks of 1 MB, made as they are read. */
function megabytes(count: number): ReadableStream<Uint8Array> {
  const chunk = new Uint8Array(1024 * 1024);
  let sent = 0;
  return new ReadableStream({
    pull(controller) {
      if (sent++ < count) controller.enqueue(chunk);
      else controller.close();
    },
  });
}

describe('PublicFileDownloader', () => {
  test("never fetches the server's own network, nor anything but a web link", async () => {
    await expect(download('http://127.0.0.1/admin')).rejects.toThrow('This address is private.');
    await expect(download('http://169.254.169.254/latest/meta-data/')).rejects.toThrow('This address is private.');
    await expect(download('http://[::ffff:10.0.0.1]/x.pdf')).rejects.toThrow('This address is private.');
    await expect(download('file:///etc/passwd')).rejects.toThrow('Only web links can be read.');
    await expect(download('https://example.org:8443/x.pdf')).rejects.toThrow('Only web links can be read.');
  });

  test('names the file as the site does, `filename*` first, else after the link', async () => {
    const dispositions: Record<string, string> = {
      '/a': `attachment; filename="plain.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`,
      '/b': 'attachment; filename="bail 2026.pdf"',
    };
    serve((url) => {
      const disposition = dispositions[new URL(url).pathname];
      return new Response('%PDF', {
        headers: { 'content-type': 'application/pdf', ...(disposition ? { 'content-disposition': disposition } : {}) },
      });
    });

    expect(await download(`${HOST}/a`)).toEqual({
      url: `${HOST}/a`,
      name: 'résumé.pdf',
      mediaType: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF'),
    });
    expect((await download(`${HOST}/b`)).name).toBe('bail 2026.pdf');
    expect((await download(`${HOST}/docs/facture%20mai.pdf`)).name).toBe('facture mai.pdf');
  });

  test('follows a redirect and gives the address it ended at', async () => {
    const fetched = serve((url) =>
      url.endsWith('/old')
        ? new Response(null, { status: 302, headers: { location: '/new/notes.txt' } })
        : new Response('Bonjour', { headers: { 'content-type': 'text/plain' } }),
    );

    const file = await download(`${HOST}/old`);
    expect(file).toMatchObject({ url: `${HOST}/new/notes.txt`, name: 'notes.txt', mediaType: 'text/plain' });
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  test('refuses a file announced or found over the size limit', async () => {
    const tooBig = 'The file is over 50 MB: it cannot be read.';
    serve(() => new Response('x', { headers: { 'content-length': String(MAX_FILE_BYTES + 1) } }));
    await expect(download(`${HOST}/big.pdf`)).rejects.toThrow(tooBig);
    serve(() => new Response(megabytes(MAX_FILE_BYTES / 1024 / 1024 + 1)));
    await expect(download(`${HOST}/endless.pdf`)).rejects.toThrow(tooBig);
  });
});
