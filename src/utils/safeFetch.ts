export async function safeFetchJson<T = unknown>(
  url: string,
  options: RequestInit & { retries?: number } = {}
): Promise<T | null> {
  const { retries = 1, signal, ...init } = options;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) return null;
    try {
      const res = await fetch(url, { cache: 'no-store', ...init, signal });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch (err: unknown) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return null;
      }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
}
