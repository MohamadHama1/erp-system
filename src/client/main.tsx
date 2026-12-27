import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { App, loadPageAt } from './App.tsx';
import { initI18n } from './i18n/index.ts';
import { browserStorage, PreferencesProvider } from './lib/PreferencesProvider.tsx';
import { readPreferences } from './lib/preferences.ts';
import './styles/app.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

// The page's own code, while the texts and the session are still on their way (SPEC-platform §8.7).
loadPageAt(window.location.pathname);

const preferences = readPreferences(browserStorage(), navigator.languages);
await initI18n(preferences.language);

// App.tsx has every route. This kind of router is what lets a form ask before it's left with
// unsaved changes (useBlocker, T32).
const router = createBrowserRouter([{ path: '*', element: <App /> }]);

createRoot(container).render(
  <StrictMode>
    <PreferencesProvider initial={preferences}>
      <RouterProvider router={router} />
    </PreferencesProvider>
  </StrictMode>,
);
