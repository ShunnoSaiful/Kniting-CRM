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
  primaryShade: 6,
  colors: { brand: ['#ececff', '#d5d5ff', '#b0b0ff', '#8a8af7', '#6565ee', '#4747e8', '#2b2be3', '#2323c4', '#1b1ba0', '#14147a'] },
  fontFamily: '"Noto Sans", "Noto Sans Bengali", system-ui, sans-serif',
  defaultRadius: 'md',
});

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
