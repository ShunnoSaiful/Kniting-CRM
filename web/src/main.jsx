import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { MantineProvider, createTheme } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { I18nProvider } from './i18n.jsx';
import { WarnProvider } from './components/Warn.jsx';
import { queryClient } from './queryClient.js';
import App from './App.jsx';
import '@fontsource/noto-sans-bengali/400.css';
import '@fontsource/noto-sans-bengali/600.css';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/600.css';
import './index.css';
import '@mantine/core/styles.layer.css';
import '@mantine/dates/styles.layer.css';

const theme = createTheme({
  primaryColor: 'brand',
  primaryShade: 7,
  colors: { brand: ['#e5f2ef', '#c6e4de', '#9fd0c6', '#72b9ac', '#47a090', '#23897a', '#0f7868', '#0b6b5d', '#095a4e', '#064238'] },
  fontFamily: '"Noto Sans", "Noto Sans Bengali", system-ui, sans-serif',
  defaultRadius: 'md',
});

import { applyCachedLayout, applyCachedTheme, applyTheme, saveBrand } from './lib/theme.js';
applyCachedLayout();
applyCachedTheme();
fetch('/api/branding').then((r) => (r.ok ? r.json() : null)).then((c) => { if (c) { applyTheme(c); saveBrand(c); window.dispatchEvent(new Event('brand')); } }).catch(() => {});
import { watchTables } from './lib/cards.js';
watchTables();

createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={queryClient}>
    <MantineProvider theme={theme} defaultColorScheme="light">
      <DatesProvider settings={{ firstDayOfWeek: 6 }}>
        <I18nProvider>
          <BrowserRouter>
            <WarnProvider><App /></WarnProvider>
          </BrowserRouter>
        </I18nProvider>
      </DatesProvider>
    </MantineProvider>
  </QueryClientProvider>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
