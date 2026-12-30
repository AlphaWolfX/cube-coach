import { vi } from 'vitest';

/** Stands in for GitHub. The only key it knows is "good". Undo with `vi.unstubAllGlobals()`. */
export function github(repo: { private: boolean } | null) {
  const files = new Map<string, string>();
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.github.com', '');
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if ((init.headers as Record<string, string>).Authorization !== 'Bearer good') return json({}, 401);
    if (path === '/user') return json({ login: 'someone' });
    if (path === '/repos/someone/cube-coach-data') return repo ? json({ ...repo, default_branch: 'main' }) : json({}, 404);
    if (init.method === 'PUT') {
      const name = path.split('/contents/')[1];
      files.set(name, new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(init.body as string).content), (c) => c.charCodeAt(0))));
      return json({}, 201);
    }
    if (path.includes('/git/trees/')) {
      return files.size ? json({ truncated: false, tree: [...files.keys(), 'README.md'].map((name) => ({ path: name, type: 'blob', sha: encodeURIComponent(name) })) }) : json({}, 409);
    }
    return new Response(files.get(decodeURIComponent(path.split('/git/blobs/')[1])));
  });
  vi.stubGlobal('fetch', fetch);
  return { files, fetch, repo };
}
