// T04 hello-world page: proves the browser, the API and the build fit together.
// T10 replaces it with the real app shell (layout, navigation, languages, themes).
import { useEffect, useState } from 'react';

type Health = 'checking' | 'ok' | 'unavailable';

export function App() {
  const [health, setHealth] = useState<Health>('checking');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: { status?: string }) => setHealth(body.status === 'ok' ? 'ok' : 'unavailable'))
      .catch(() => {
        if (!controller.signal.aborted) setHealth('unavailable');
      });
    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>ERP System</h1>
      <p>
        API: <span data-testid="health">{health}</span>
      </p>
    </main>
  );
}
