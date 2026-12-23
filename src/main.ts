import React from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './app/AppShell';

// Manage Service Worker & cache-busting
if ('serviceWorker' in navigator) {
  const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  if (isDev) {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const reg of registrations) reg.unregister();
    });
    if ('caches' in window) {
      caches.keys().then((names) => {
        for (const name of names) caches.delete(name);
      });
    }
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          void reg.update().catch(() => {});
        })
        .catch(() => {});
    });
  }
}

function getInviteFromURL(): { roomCode: string; roomSecret?: string } | null {
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash.replace(/^#/, '');
  const hashParams = hash ? new URLSearchParams(hash) : null;
  const rawSecret = hashParams?.get('k')?.trim() || '';
  const roomSecret = /^[A-Za-z0-9_-]{16,64}$/.test(rawSecret) ? rawSecret : undefined;

  const qRoom = params.get('room')?.replace(/\s+/g, '').toUpperCase();
  if (qRoom && /^[A-Z0-9]{6,8}$/.test(qRoom)) {
    return { roomCode: qRoom, roomSecret };
  }
  if (hashParams) {
    const hRoom = hashParams.get('room')?.replace(/\s+/g, '').toUpperCase();
    if (hRoom && /^[A-Z0-9]{6,8}$/.test(hRoom)) {
      return { roomCode: hRoom, roomSecret };
    }
    const directMatch = hash.replace(/\s+/g, '').match(/^([A-Za-z0-9]{6})$/);
    if (directMatch) return { roomCode: directMatch[1].toUpperCase() };
  }
  return null;
}

const rootEl = document.getElementById('app');
if (rootEl) {
  try {
    if (sessionStorage.getItem('pp-launch-glide') === '1') {
      sessionStorage.removeItem('pp-launch-glide');
      rootEl.classList.add('pp-launch-enter');
    }
  } catch {
    // Ignore sessionStorage restrictions
  }

  const invite = getInviteFromURL();
  if (invite) {
    window.history.replaceState({}, '', window.location.pathname);
  }

  createRoot(rootEl).render(
    React.createElement(AppShell, {
      initialRoomFromUrl: invite?.roomCode ?? null,
      initialSecretFromUrl: invite?.roomSecret ?? null,
    }),
  );
}
