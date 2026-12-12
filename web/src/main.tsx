import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import './colors.css';
import { setupPrintLight } from './components/ColorMode';
import App from './App';
import { registerPwa, setupNative } from './pwa';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

setupPrintLight();
registerPwa();
setupNative();
