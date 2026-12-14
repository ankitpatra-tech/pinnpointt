import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, Check, ExternalLink, Eye, EyeOff, RotateCcw, Server, X } from 'lucide-react';
import {
  CUSTOM_ICE_STORAGE_KEY,
  readCustomIceSettings,
  resolveAndCacheCustomIceServers,
  type CustomIceSettings,
} from '../../lib/webrtc/PeerConnection';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (usingCustomRelay: boolean) => void;
  isConnected?: boolean;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  onSaved,
  isConnected = false,
}) => {
  const reduceMotion = useReducedMotion();
  const [meteredAppName, setMeteredAppName] = useState('');
  const [meteredApiKey, setMeteredApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showAdvancedTurn, setShowAdvancedTurn] = useState(false);
  const [turnUrl, setTurnUrl] = useState('');
  const [turnUsername, setTurnUsername] = useState('');
  const [turnCredential, setTurnCredential] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'info'; text: string } | null>(null);

  const firstInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const saved = readCustomIceSettings();
    setMeteredAppName(saved?.meteredAppName || '');
    setMeteredApiKey(saved?.meteredApiKey || '');
    setTurnUrl(saved?.turnUrl || '');
    setTurnUsername(saved?.turnUsername || '');
    setTurnCredential(saved?.turnCredential || '');
    setShowAdvancedTurn(Boolean(saved?.turnUrl));
    setStatusMessage(null);
    const t = window.setTimeout(() => firstInputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, open]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanApp = meteredAppName.trim();
    const cleanKey = meteredApiKey.trim();
    const cleanUrl = turnUrl.trim();
    const cleanUser = turnUsername.trim();
    const cleanCred = turnCredential.trim();

    if (!cleanApp && !cleanKey && !cleanUrl) {
      handleReset();
      return;
    }

    if ((cleanApp && !cleanKey) || (!cleanApp && cleanKey)) {
      setStatusMessage({
        kind: 'info',
        text: 'Enter both Metered App Name and API Key, or leave both empty.',
      });
      return;
    }

    if (cleanApp && !/^[a-z0-9-]+$/i.test(cleanApp)) {
      setStatusMessage({
        kind: 'info',
        text: 'Metered App Name may only contain letters, numbers, and hyphens.',
      });
      return;
    }

    if (cleanUrl) {
      const urls = cleanUrl
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean);
      const allValid = urls.length > 0 && urls.every((u) => /^(turns?|stun):[^\s]+$/i.test(u));
      if (!allValid) {
        setStatusMessage({
          kind: 'info',
          text: 'TURN URL must start with turn:, turns:, or stun:.',
        });
        return;
      }
    }

    setSaving(true);
    setStatusMessage(null);
    const nextSettings: CustomIceSettings = {
      meteredAppName: cleanApp || undefined,
      meteredApiKey: cleanKey || undefined,
      turnUrl: cleanUrl || undefined,
      turnUsername: cleanUser || undefined,
      turnCredential: cleanCred || undefined,
    };

    try {
      localStorage.setItem(CUSTOM_ICE_STORAGE_KEY, JSON.stringify(nextSettings));
      const resolved = await resolveAndCacheCustomIceServers(nextSettings);
      onSaved(resolved.usingCustomRelay);
      setStatusMessage({
        kind: 'ok',
        text:
          resolved.servers.length > 0
            ? isConnected
              ? 'Custom relay saved and verified. Takes effect on your next connection.'
              : 'Custom relay saved and ready. Relayed transfers are now unlimited.'
            : isConnected
              ? 'Credentials saved locally. Takes effect on your next connection.'
              : 'Credentials saved locally in this browser.',
      });
    } catch {
      setStatusMessage({
        kind: 'info',
        text: 'Saved in this browser. Could not pre-verify network reachability right now.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    try {
      localStorage.removeItem(CUSTOM_ICE_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    setMeteredAppName('');
    setMeteredApiKey('');
    setTurnUrl('');
    setTurnUsername('');
    setTurnCredential('');
    setShowAdvancedTurn(false);
    onSaved(false);
    setStatusMessage({
      kind: 'ok',
      text: 'Reset to default STUN + public relay policy.',
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
          onClick={onClose}
          className="fixed inset-0 z-[9995] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
        >
          <motion.div
            ref={dialogRef}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.99, y: 4 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--ds-bg)',
              borderColor: 'var(--ds-border)',
              color: 'var(--ds-ink)',
              borderRadius: 'var(--radius-lg)',
              fontFamily: 'var(--font-ui-sans)',
            }}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto border p-5 sm:p-6 shadow-xl"
          >
            {/* Modal Header */}
            <div
              className="flex items-center justify-between gap-3 pb-4 mb-4 border-b"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className="w-8 h-8 flex items-center justify-center border shrink-0"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    borderColor: 'var(--ds-border)',
                    borderRadius: 'var(--radius-md)',
                  }}
                >
                  <Server size={15} strokeWidth={1.9} aria-hidden="true" />
                </div>
                <div>
                  <h2 id="settings-modal-title" className="text-[15.5px] font-bold m-0 leading-tight">
                    Settings
                  </h2>
                  <p className="text-[12px] m-0 mt-0.5" style={{ color: 'var(--ds-ink-muted)' }}>
                    Network &amp; relay preferences
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                style={{
                  borderColor: 'var(--ds-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--ds-ink-muted)',
                }}
                className="w-8 h-8 inline-flex items-center justify-center border bg-transparent cursor-pointer hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            {/* Custom Relay Section */}
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              <div
                className="p-3.5 border space-y-2"
                style={{
                  backgroundColor: 'var(--ds-surface)',
                  borderColor: 'var(--ds-border)',
                  borderRadius: 'var(--radius-md)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">Custom Relay (Optional)</span>
                  <a
                    href="https://www.metered.ca/tools/openrelay/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#2546FF] dark:text-[#6B8AFF] no-underline hover:underline"
                  >
                    <span>Get free 20 GB key</span>
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                </div>
                <p className="text-[12.5px] leading-relaxed m-0" style={{ color: 'var(--ds-ink-muted)' }}>
                  PinnPointt is 100% free and stores nothing on servers. Paste your own free 20 GB/month Metered Open Relay credentials (no credit card required) or a custom TURN server to lift the 3 MB relayed file limit. Saved only in this browser.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="byo-metered-app"
                    className="block text-[12px] font-semibold mb-1.5"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    Metered App Name
                  </label>
                  <input
                    ref={firstInputRef}
                    id="byo-metered-app"
                    type="text"
                    value={meteredAppName}
                    onChange={(e) => setMeteredAppName(e.target.value)}
                    placeholder="e.g. my-pinnpointt-app"
                    autoComplete="off"
                    style={{
                      backgroundColor: 'var(--ds-surface)',
                      borderColor: 'var(--ds-border)',
                      color: 'var(--ds-ink)',
                      borderRadius: 'var(--radius-md)',
                    }}
                    className="w-full px-3 py-2 text-[13px] border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="byo-metered-key"
                    className="block text-[12px] font-semibold mb-1.5"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    Metered API Key
                  </label>
                  <div className="relative">
                    <input
                      id="byo-metered-key"
                      type={showApiKey ? 'text' : 'password'}
                      value={meteredApiKey}
                      onChange={(e) => setMeteredApiKey(e.target.value)}
                      placeholder="Paste Metered TURN API key"
                      autoComplete="off"
                      style={{
                        backgroundColor: 'var(--ds-surface)',
                        borderColor: 'var(--ds-border)',
                        color: 'var(--ds-ink)',
                        borderRadius: 'var(--radius-md)',
                      }}
                      className="w-full ps-3 pe-9 py-2 text-[13px] border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                      style={{ color: 'var(--ds-ink-muted)' }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 bg-transparent border-0 cursor-pointer hover:opacity-80"
                    >
                      {showApiKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                {/* Optional Generic TURN Toggle */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedTurn((v) => !v)}
                    style={{ color: 'var(--ds-ink-muted)' }}
                    className="text-[12px] font-medium bg-transparent border-0 p-0 cursor-pointer hover:underline"
                  >
                    {showAdvancedTurn ? 'Hide custom TURN server fields' : 'Or enter a custom TURN server URL'}
                  </button>

                  {showAdvancedTurn && (
                    <div className="mt-2.5 space-y-2.5 pt-2.5 border-t" style={{ borderColor: 'var(--ds-border)' }}>
                      <input
                        type="text"
                        value={turnUrl}
                        onChange={(e) => setTurnUrl(e.target.value)}
                        placeholder="turn:relay.example.com:443?transport=tcp"
                        aria-label="Custom TURN URL"
                        style={{
                          backgroundColor: 'var(--ds-surface)',
                          borderColor: 'var(--ds-border)',
                          color: 'var(--ds-ink)',
                          borderRadius: 'var(--radius-md)',
                        }}
                        className="w-full px-3 py-2 text-[12.5px] font-mono-data border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={turnUsername}
                          onChange={(e) => setTurnUsername(e.target.value)}
                          placeholder="TURN username"
                          aria-label="TURN username"
                          style={{
                            backgroundColor: 'var(--ds-surface)',
                            borderColor: 'var(--ds-border)',
                            color: 'var(--ds-ink)',
                            borderRadius: 'var(--radius-md)',
                          }}
                          className="w-full px-3 py-2 text-[12.5px] border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                        />
                        <input
                          type="password"
                          value={turnCredential}
                          onChange={(e) => setTurnCredential(e.target.value)}
                          placeholder="TURN credential"
                          aria-label="TURN credential"
                          style={{
                            backgroundColor: 'var(--ds-surface)',
                            borderColor: 'var(--ds-border)',
                            color: 'var(--ds-ink)',
                            borderRadius: 'var(--radius-md)',
                          }}
                          className="w-full px-3 py-2 text-[12.5px] border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {statusMessage && (
                <div
                  role="status"
                  style={{
                    backgroundColor:
                      statusMessage.kind === 'ok' ? 'var(--ds-success-soft)' : 'var(--ds-warning-soft)',
                    color: statusMessage.kind === 'ok' ? 'var(--ds-success)' : 'var(--ds-warning)',
                    borderColor: 'var(--ds-border)',
                    borderRadius: 'var(--radius-md)',
                  }}
                  className="px-3 py-2 text-[12.5px] font-medium border flex items-start gap-2"
                >
                  {statusMessage.kind === 'ok' ? (
                    <Check size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{statusMessage.text}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handleReset}
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                    borderRadius: 'var(--radius-md)',
                  }}
                  className="inline-flex items-center gap-1.5 border px-3.5 py-2 text-[12.5px] font-semibold cursor-pointer hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>Reset to Default</span>
                </motion.button>

                <motion.button
                  type="submit"
                  disabled={saving}
                  whileTap={{ scale: 0.97 }}
                  style={{
                    borderRadius: 'var(--radius-md)',
                  }}
                  className="inline-flex items-center gap-1.5 bg-[#111111] dark:bg-[#F5F5F5] text-white dark:text-[#0F1115] px-4 py-2 text-[12.5px] font-semibold border-0 cursor-pointer hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4F00]"
                >
                  <span>{saving ? 'Saving...' : 'Save Settings'}</span>
                </motion.button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
