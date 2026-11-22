import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { TalabiaGate } from './talabia-gate';
import { App } from './App';
import { AuthProvider } from './app/auth';
import { ThemeProvider } from './app/theme';
import { ToastProvider } from './app/toast';
import { I18nProvider } from './app/i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/app.css';

if (typeof window !== 'undefined') {
  (window as any).taskflowDesktop?.maximize?.();

  // معالجة فورية لأخطاء تحميل الحزم الديناميكية لتجنب الشاشات السوداء بعد التحديثات
  window.addEventListener('vite:preloadError', (event) => {
    console.warn('Vite preload error detected:', event);
    event.preventDefault?.();
    const lastReload = Number(sessionStorage.getItem('taskflow.last_preload_reload') || '0');
    if (Date.now() - lastReload > 8_000) {
      sessionStorage.setItem('taskflow.last_preload_reload', String(Date.now()));
      window.location.reload();
    }
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root not found');

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <HashRouter>
              <AuthProvider>
                <TalabiaGate><App /></TalabiaGate>
              </AuthProvider>
            </HashRouter>
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>
    </ErrorBoundary>
  </StrictMode>,
);
