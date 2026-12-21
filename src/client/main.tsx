// First, before any module that builds a Zod schema loads.
import './zod-setup.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { initI18n } from './i18n/index.ts';
import { browserStorage, PreferencesProvider } from './lib/PreferencesProvider.tsx';
import { readPreferences } from './lib/preferences.ts';
import './styles/app.css';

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
