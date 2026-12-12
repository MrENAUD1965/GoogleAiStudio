import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, Usb, X } from 'lucide-react';

interface InstallMobileModalProps {
  open: boolean;
  onClose: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onTriggerInstall: () => Promise<boolean>;
}

export const InstallMobileModal: React.FC<InstallMobileModalProps> = ({
  open,
  onClose,
  isInstallable,
  isInstalled,
  isIOS,
  onTriggerInstall,
}) => {
  const [activeTab, setActiveTab] = useState<'usb' | 'pwa'>('usb');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const manifestUrl = `${currentOrigin}/manifest.webmanifest`;

  const adbBridgeCmd = 'adb reverse tcp:3000 tcp:3000';
  const twaBuildCmd = `npx @bubblewrap/cli init --manifest="${manifestUrl}" && npx @bubblewrap/cli build`;
  const adbInstallCmd = 'adb install -r app-release-signed.apk';

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#191714] border border-[#302b25] text-[#f4efe6] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2b2620]">
          <div className="flex items-center gap-3">
            <Smartphone className="w-5 h-5 text-amber-400 shrink-0" />
            <h2
              id="install-modal-title"
              className="font-display text-lg font-semibold tracking-tight"
            >
              Install on Phone or Tablet
            </h2>
          </div>
          <button
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#a89f91] hover:text-white hover:bg-[#26221d] transition-colors"
            aria-label="Close install dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#12100e] border border-[#2b2620]">
            <button
              onClick={() => setActiveTab('usb')}
              className={`min-h-[42px] flex items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'usb'
                  ? 'bg-[#2a251f] text-amber-300'
                  : 'text-[#a89f91] hover:text-[#f4efe6]'
              }`}
            >
              <Usb className="w-4 h-4" />
              USB Cable Setup (ADB)
            </button>
            <button
              onClick={() => setActiveTab('pwa')}
              className={`min-h-[42px] flex items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'pwa'
                  ? 'bg-[#2a251f] text-amber-300'
                  : 'text-[#a89f91] hover:text-[#f4efe6]'
              }`}
            >
              <Download className="w-4 h-4" />
              Direct Browser Install
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[72vh] overflow-y-auto text-sm leading-relaxed">
          {activeTab === 'usb' ? (
            <>
              <p className="text-[#c9c0b2]">
                Connect your Android phone or tablet to your computer via USB to install Crownfall as a full-screen standalone app with offline Solo AI and real-time multiplayer.
              </p>

              <div className="space-y-2">
                <h3 className="font-semibold text-amber-300">
                  1. Enable USB Debugging on Device
                </h3>
                <p className="text-xs text-[#a89f91]">
                  Open <strong>Settings → About phone</strong> and tap <strong>Build number</strong> 7 times. Then open <strong>Developer options</strong> and turn on <strong>USB debugging</strong>. Plug in your USB cable and tap <strong>Allow</strong> on the device prompt.
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="font-semibold text-amber-300">
                  2. Instant USB Tunnel & Home Screen Install
                </h3>
                <p className="text-xs text-[#a89f91]">
                  Forward port 3000 directly over USB so your phone opens the local game with zero Wi-Fi configuration, then open <span className="font-mono text-[#f4efe6]">http://localhost:3000</span> in Chrome on your phone and tap <strong>Install App</strong>:
                </p>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#11100e] border border-[#2c2721] px-3.5 py-2.5">
                  <code className="font-mono text-xs text-amber-200 truncate">
                    {adbBridgeCmd}
                  </code>
                  <button
                    onClick={() => copyText('adb-bridge', adbBridgeCmd)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#26221d] hover:bg-[#322d26] text-xs font-medium text-[#f4efe6] flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    {copiedId === 'adb-bridge' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="font-semibold text-amber-300">
                  3. Optional: Package & Sideload Signed APK via USB
                </h3>
                <p className="text-xs text-[#a89f91]">
                  To compile a native Android APK wrapper from this PWA manifest and push it directly over USB:
                </p>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#11100e] border border-[#2c2721] px-3.5 py-2.5">
                    <code className="font-mono text-xs text-[#e3dacb] truncate">
                      {twaBuildCmd}
                    </code>
                    <button
                      onClick={() => copyText('twa-build', twaBuildCmd)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#26221d] hover:bg-[#322d26] text-xs font-medium text-[#f4efe6] flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      {copiedId === 'twa-build' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#11100e] border border-[#2c2721] px-3.5 py-2.5">
                    <code className="font-mono text-xs text-amber-200 truncate">
                      {adbInstallCmd}
                    </code>
                    <button
                      onClick={() => copyText('adb-install', adbInstallCmd)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#26221d] hover:bg-[#322d26] text-xs font-medium text-[#f4efe6] flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      {copiedId === 'adb-install' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {isInstalled ? (
                <div className="rounded-xl bg-emerald-950/50 border border-emerald-800/50 p-4 text-emerald-200 text-sm">
                  Crownfall is already installed and running as a standalone app on this device.
                </div>
              ) : isInstallable ? (
                <div className="space-y-3">
                  <p className="text-[#c9c0b2]">
                    Your browser supports direct standalone installation with offline caching for Solo AI and Pass & Play matches.
                  </p>
                  <button
                    onClick={async () => {
                      const ok = await onTriggerInstall();
                      if (ok) onClose();
                    }}
                    className="w-full min-h-[48px] rounded-xl bg-amber-500 hover:bg-amber-400 text-[#121110] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    Install Crownfall App Now
                  </button>
                </div>
              ) : isIOS ? (
                <div className="space-y-3">
                  <p className="text-[#c9c0b2]">
                    On iPhone or iPad Safari, install directly to your home screen:
                  </p>
                  <ol className="list-decimal list-inside space-y-2 text-xs text-[#d6cec0]">
                    <li>
                      Tap the <strong>Share</strong> icon in the Safari toolbar.
                    </li>
                    <li>
                      Scroll down and choose <strong>Add to Home Screen</strong>.
                    </li>
                    <li>
                      Tap <strong>Add</strong> to launch Crownfall full-screen with offline play.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-[#c9c0b2]">
                    Open this page in Chrome, Edge, or Safari on your mobile device (or over USB via <span className="font-mono text-amber-200">adb reverse</span>) and select <strong>Install app</strong> / <strong>Add to Home Screen</strong> from the browser menu.
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#11100e] border border-[#2c2721] px-3.5 py-2.5">
                    <code className="font-mono text-xs text-[#e3dacb] truncate">
                      {currentOrigin}
                    </code>
                    <button
                      onClick={() => copyText('app-url', currentOrigin)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#26221d] hover:bg-[#322d26] text-xs font-medium text-[#f4efe6] flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      {copiedId === 'app-url' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy URL
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
