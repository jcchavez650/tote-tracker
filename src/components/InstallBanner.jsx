import React, { useEffect, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import ToteIcon from './ToteIcon.jsx';

const DISMISS_KEY = 'installBannerDismissedAt';
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000; // ask again after 2 weeks

function isInstalled() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
}
function recentlyDismissed() {
  try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < SNOOZE_MS; } catch { return false; }
}

// Offers to install Tote Tracker as an app on the home screen.
// Android/desktop: one-tap Install button. iPhone: Share → Add to Home Screen hint.
export default function InstallBanner() {
  const { t } = useLang();
  const [canPrompt, setCanPrompt] = useState(() => !!window.__installPrompt);
  const [hidden, setHidden] = useState(() => isInstalled() || recentlyDismissed());

  useEffect(() => {
    const onInstallable = () => setCanPrompt(true);
    const onInstalled = () => setHidden(true);
    window.addEventListener('tote-installable', onInstallable);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('tote-installable', onInstallable);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const ios = isIOS();
  if (hidden || (!canPrompt && !ios)) return null;

  async function install() {
    const evt = window.__installPrompt;
    if (!evt) return;
    evt.prompt();
    const { outcome } = await evt.userChoice;
    window.__installPrompt = null;
    setCanPrompt(false);
    if (outcome === 'accepted') setHidden(true);
  }

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
    setHidden(true);
  }

  return (
    <div className="section" style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16, padding: '14px 16px' }}>
      <div className="logo-icon" style={{ width: 40, height: 40, flexShrink: 0 }}><ToteIcon size={22} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{t('install.title')}</div>
        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2, lineHeight: 1.4 }}>
          {canPrompt ? t('install.body') : t('install.iosBody')}
        </div>
      </div>
      {canPrompt && (
        <button className="btn btn-primary btn-sm" onClick={install}>{t('install.button')}</button>
      )}
      <button className="delete-btn" onClick={dismiss} title={t('install.dismiss')} aria-label={t('install.dismiss')}>✕</button>
    </div>
  );
}
