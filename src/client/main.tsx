import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { config as zodConfig } from 'zod';
import { App } from './App.tsx';
import { initI18n } from './i18n/index.ts';
import { browserStorage, PreferencesProvider } from './lib/PreferencesProvider.tsx';
import { readPreferences } from './lib/preferences.ts';
import './styles/app.css';

// Zod checks whether it may compile parsers with `new Function`. The CSP forbids eval (HDR-2), and
// the browser reports even the caught attempt, so the browser build never tries.
zodConfig({ jitless: true });

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

const preferences = readPreferences(browserStorage(), navigator.languages);
await initI18n(preferences.language);

createRoot(container).render(
  <StrictMode>
    <PreferencesProvider initial={preferences}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </PreferencesProvider>
  </StrictMode>,
);
