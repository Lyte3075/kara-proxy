import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock, Settings as SettingsIcon, Bug } from "lucide-react";
import AddressBar from "@/proxy/AddressBar";
import ProxyView from "@/proxy/ProxyView";
import HistoryPanel from "@/proxy/HistoryPanel";
import StartPage from "@/proxy/StartPage";
import SettingsPage from "@/proxy/SettingsPage";
import { DeployHelpModal } from "@/proxy/SettingsModal";
import TabBar from "@/proxy/TabBar";
import ProxyPal from "@/proxy/ProxyPal";
import VaultPanel from "@/proxy/VaultPanel";
import StatsDashboard from "@/proxy/StatsDashboard";
import type {
  HistoryEntry, Settings, Shortcut, Bookmark, BrowserTab, VaultEntry,
  EncryptedVault, BackupFile, SearchEngine, ProxyStats, CustomPalette, SpeedTestResult,
} from "@/proxy/types";
import { TRACKER_DOMAINS } from "@/proxy/types";
import defaults from "../defaults.json";
import {
  buildSearchUrl, createTab, getSearchEngine,
  loadBookmarks, loadCustomEngines, loadEncryptedVault, loadHistory, loadSettings,
  loadShortcuts, loadStats, loadCustomPalettes, loadSpeedTests,
  normalizeInput, recordBlocked, recordRequest,
  saveBookmarks, saveCustomEngines, saveEncryptedVault, saveHistory, saveSettings,
  saveShortcuts, saveStats, saveCustomPalettes, saveSpeedTest,
  applyCustomPalette, uid, buildTranslatedPageUrl, restoreOriginalPageUrl,
} from "@/proxy/utils";

function applyTabFavicon(faviconUrl: string, fallbackIcon = "/Kara.png") {
  let iconUrl = fallbackIcon;

  try {
    const parsed = new URL(faviconUrl.trim(), window.location.href);
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.href !== window.location.href) {
      iconUrl = parsed.href;
    }
  } catch {
    // Keep Kara's own icon when the saved URL is empty or invalid.
  }

  for (const rel of ["icon", "shortcut icon"]) {
    let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement("link");
      link.rel = rel;
      document.head.appendChild(link);
    }
    // A broken remote icon must never leave the browser tab without an icon.
    link.onerror = () => {
      link.onerror = null;
      link.href = fallbackIcon;
    };
    link.href = iconUrl;
  }
}

function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [defaultLogo, setDefaultLogo] = useState(() => {
    const options = defaults.logoOptions ?? [];
    try {
      const saved = localStorage.getItem("kara.defaultLogo");
      return options.some((logo) => logo.src === saved) ? saved! : (options[0]?.src ?? "/Kara.png");
    } catch { return options[0]?.src ?? "/Kara.png"; }
  });
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [shortcuts, setShortcuts] = useState<Shortcut[]>(() => loadShortcuts());
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(() => loadBookmarks());
  const [encryptedVault, setEncryptedVault] = useState<EncryptedVault | null>(() => loadEncryptedVault());
  const [vaultEntries, setVaultEntries] = useState<VaultEntry[] | null>(null);
  const [customEngines, setCustomEngines] = useState<SearchEngine[]>(() => loadCustomEngines());
  const [customPalettes, setCustomPalettes] = useState<CustomPalette[]>(() => loadCustomPalettes());
  const [stats, setStats] = useState<ProxyStats>(() => loadStats());
  const [speedTests, setSpeedTests] = useState<SpeedTestResult[]>(() => loadSpeedTests());
  const [restoredTabs] = useState(() => {
    try {
      const saved = sessionStorage.getItem("kara.openTabs");
      if (!saved) return null;
      const parsed = JSON.parse(saved) as { tabs?: BrowserTab[]; activeTabId?: string };
      if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
      const validTabs = parsed.tabs.filter((tab) =>
        tab && typeof tab.id === "string" &&
        (tab.url === null || typeof tab.url === "string") &&
        (tab.iframeUrl === null || typeof tab.iframeUrl === "string") &&
        Array.isArray(tab.history) && typeof tab.navIdx === "number"
      ).map((tab) => ({ ...tab, loading: false, error: null }));
      if (validTabs.length === 0) return null;
      return {
        tabs: validTabs.slice(0, 30),
        activeTabId: validTabs.some((tab) => tab.id === parsed.activeTabId)
          ? parsed.activeTabId!
          : validTabs[0].id,
      };
    } catch {
      return null;
    }
  });
  const [tabs, setTabs] = useState<BrowserTab[]>(() => restoredTabs?.tabs ?? [createTab()]);
  const [activeTabId, setActiveTabId] = useState(() => restoredTabs?.activeTabId ?? tabs[0].id);
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [proxyPalsEnabled, setProxyPalsEnabled] = useState(() => { try { return localStorage.getItem("kara.proxyPals.enabled") === "true"; } catch { return false; } });
  const [mascotAction, setMascotAction] = useState("idle");
  const [palsUnlocked, setPalsUnlocked] = useState(() => { try { return localStorage.getItem("kara.proxyPals.unlocked") === "true"; } catch { return false; } });
  const [selectedPal, setSelectedPal] = useState(() => { try { return localStorage.getItem("kara.proxyPals.selected") || "theme"; } catch { return "theme"; } });
  const [palPickerOpen, setPalPickerOpen] = useState(false);
  const palTapRef = useRef({ count: 0, startedAt: 0 });
  const [autofillPayload, setAutofillPayload] = useState<{ username: string; password: string; nonce: number } | null>(null);

  const handleBrandTap = () => {
    handleHome();
    const now = Date.now();
    // Require nine taps every time, even if Proxy Pals were unlocked before.
    if (!palTapRef.current.startedAt || now - palTapRef.current.startedAt > 6000) {
      palTapRef.current = { count: 0, startedAt: now };
    }
    palTapRef.current.count += 1;
    if (palTapRef.current.count >= 9) {
      setPalsUnlocked(true);
      setPalPickerOpen(true);
      palTapRef.current = { count: 0, startedAt: 0 };
    }
  };

  const searchEngine = useMemo(() => getSearchEngine(settings.searchEngineId, customEngines), [settings.searchEngineId, customEngines]);
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  useEffect(() => {
    const enabled = settings.tabCloakEnabled;
    document.title = enabled && settings.tabCloakTitle.trim()
      ? settings.tabCloakTitle.trim()
      : "Kara Chroma's Proxy";
    applyTabFavicon(enabled ? settings.tabCloakFavicon : defaultLogo, defaultLogo);
  }, [settings.tabCloakEnabled, settings.tabCloakTitle, settings.tabCloakFavicon, defaultLogo]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme-color", settings.themeColor);
    root.setAttribute("data-theme-mode", settings.themeMode);
    if (settings.customPaletteId) {
      const palette = customPalettes.find((p) => p.id === settings.customPaletteId);
      applyCustomPalette(palette ?? null);
    } else {
      applyCustomPalette(null);
    }
  }, [settings.themeColor, settings.themeMode, settings.customPaletteId, customPalettes]);

  useEffect(() => saveHistory(history), [history]);
  useEffect(() => { try { localStorage.setItem("kara.defaultLogo", defaultLogo); } catch {} }, [defaultLogo]);
  useEffect(() => { try { localStorage.setItem("kara.proxyPals.enabled", String(proxyPalsEnabled)); } catch {} }, [proxyPalsEnabled]);
  useEffect(() => { try { localStorage.setItem("kara.proxyPals.unlocked", String(palsUnlocked)); } catch {} }, [palsUnlocked]);
  useEffect(() => { try { localStorage.setItem("kara.proxyPals.selected", selectedPal); } catch {} }, [selectedPal]);
  const mascotActionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityRef = useRef(Date.now());
  const recentErrorsRef = useRef<number[]>([]);
  const baseMascotAction = activeTab.error ? "error" : activeTab.loading ? "loading" : "idle";
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ action?: string; duration?: number }>).detail;
      if (detail?.action === "reset") {
        if (mascotActionTimer.current) clearTimeout(mascotActionTimer.current);
        mascotActionTimer.current = null;
        setMascotAction(baseMascotAction);
        return;
      }
      if (!detail?.action) return;
      if (mascotActionTimer.current) clearTimeout(mascotActionTimer.current);
      setMascotAction(detail.action);
      if (detail.duration) mascotActionTimer.current = setTimeout(() => { mascotActionTimer.current = null; setMascotAction(baseMascotAction); }, detail.duration);
    };
    window.addEventListener("kara:mascot-action", handler);
    return () => { window.removeEventListener("kara:mascot-action", handler); if (mascotActionTimer.current) clearTimeout(mascotActionTimer.current); };
  }, [baseMascotAction]);
  useEffect(() => {
    setMascotAction(baseMascotAction);
  }, [baseMascotAction]);
  useEffect(() => {
    const wakeFromSleep = () => {
      lastActivityRef.current = Date.now();
      setMascotAction((current) => {
        if (current !== "sleepy") return current;
        if (mascotActionTimer.current) clearTimeout(mascotActionTimer.current);
        mascotActionTimer.current = setTimeout(() => {
          mascotActionTimer.current = null;
          setMascotAction(baseMascotAction);
        }, 3000);
        return "loading";
      });
    };
    const recordActivity = () => { lastActivityRef.current = Date.now(); };
    const syncSleepState = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastActivityRef.current >= 120000) {
        if (mascotActionTimer.current) clearTimeout(mascotActionTimer.current);
        mascotActionTimer.current = null;
        setMascotAction("sleepy");
      }
    };
    document.addEventListener("visibilitychange", syncSleepState);
    window.addEventListener("pageshow", syncSleepState);
    window.addEventListener("pointerdown", wakeFromSleep, { passive: true });
    window.addEventListener("touchstart", wakeFromSleep, { passive: true });
    window.addEventListener("pointermove", recordActivity, { passive: true });
    window.addEventListener("keydown", recordActivity);
    window.addEventListener("scroll", recordActivity, { passive: true });
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastActivityRef.current >= 120000) {
        setMascotAction("sleepy");
      }
    }, 5000);
    return () => {
      document.removeEventListener("visibilitychange", syncSleepState);
      window.removeEventListener("pageshow", syncSleepState);
      window.removeEventListener("pointerdown", wakeFromSleep);
      window.removeEventListener("touchstart", wakeFromSleep);
      window.removeEventListener("pointermove", recordActivity);
      window.removeEventListener("keydown", recordActivity);
      window.removeEventListener("scroll", recordActivity);
      clearInterval(timer);
    };
  }, [baseMascotAction]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveShortcuts(shortcuts), [shortcuts]);
  useEffect(() => saveBookmarks(bookmarks), [bookmarks]);
  useEffect(() => saveEncryptedVault(encryptedVault), [encryptedVault]);
  useEffect(() => saveCustomEngines(customEngines), [customEngines]);
  useEffect(() => saveStats(stats), [stats]);
  useEffect(() => saveCustomPalettes(customPalettes), [customPalettes]);

  useEffect(() => {
    try {
      sessionStorage.setItem("kara.openTabs", JSON.stringify({ tabs, activeTabId }));
    } catch (error) {
      console.warn("[Kara] Could not save open tabs for session recovery.", error);
    }
  }, [tabs, activeTabId]);

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (!e.data) return;
      if (e.data.type === "kara-stats" && typeof e.data.bytes === "number") setStats((prev) => recordRequest(prev, e.data.bytes));
      else if (e.data.type === "kara-blocked") setStats((prev) => recordBlocked(prev));
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  /* ---------- tab helpers ---------- */
  const updateTab = useCallback((id: string, patch: Partial<BrowserTab>) => setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t))), []);
  const updateActiveTab = useCallback((patch: Partial<BrowserTab>) => updateTab(activeTabId, patch), [activeTabId, updateTab]);
  const newTab = useCallback(() => { const t = createTab(); setTabs((p) => [...p, t]); setActiveTabId(t.id); setInput(""); setHistoryOpen(false); setStatsOpen(false); window.setTimeout(() => window.dispatchEvent(new CustomEvent("kara:mascot-action", { detail: { action: "excited", duration: 1800 } })), 80); }, []);
  const closeTab = useCallback((id: string) => { setTabs((prev) => { if (prev.length === 1) return prev; const idx = prev.findIndex((t) => t.id === id); const f = prev.filter((t) => t.id !== id); if (id === activeTabId) setActiveTabId(f[Math.max(0, idx - 1)].id); return f; }); }, [activeTabId]);
  const selectTab = useCallback((id: string) => { setActiveTabId(id); setHistoryOpen(false); setStatsOpen(false); }, []);

  /* ---------- navigation ---------- */
  const navigateTo = useCallback((rawTarget: string, tabId: string = activeTabId) => {
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const normalized = normalizeInput(rawTarget);
    const finalTarget = normalized ?? buildSearchUrl(searchEngine, rawTarget.trim());
    const newHistory = tab.navIdx < tab.history.length - 1 ? tab.history.slice(0, tab.navIdx + 1) : [...tab.history];
    newHistory.push(finalTarget);
    const frameTarget = settings.translateEnabled ? buildTranslatedPageUrl(finalTarget, settings.translateLanguage) : finalTarget;
    let initialTitle = finalTarget;
    try { initialTitle = new URL(finalTarget).hostname.replace(/^www\./, "") || finalTarget; } catch {}
    updateTab(tabId, { title: initialTitle, url: finalTarget, iframeUrl: frameTarget, loading: true, error: null, history: newHistory, navIdx: newHistory.length - 1 });
    if (tabId === activeTabId) setInput(finalTarget);
    setStatsOpen(false); setHistoryOpen(false);
    setHistory((prev) => { const entry: HistoryEntry = { url: finalTarget, displayUrl: finalTarget.replace(/^https?:\/\//, ""), title: finalTarget.replace(/^https?:\/\//, ""), ts: Date.now() }; return [entry, ...prev.filter((h) => h.url !== finalTarget)].slice(0, 100); });
  }, [tabs, activeTabId, searchEngine, settings.translateEnabled, settings.translateLanguage, updateTab]);

  const goBack = useCallback(() => { if (activeTab.navIdx <= 0) return; const i = activeTab.navIdx - 1; const t = activeTab.history[i]; const frameTarget = settings.translateEnabled ? buildTranslatedPageUrl(t, settings.translateLanguage) : t; updateActiveTab({ navIdx: i, url: t, iframeUrl: frameTarget, loading: true, error: null }); setInput(t); }, [activeTab, settings.translateEnabled, settings.translateLanguage, updateActiveTab]);
  const goForward = useCallback(() => { if (activeTab.navIdx >= activeTab.history.length - 1) return; const i = activeTab.navIdx + 1; const t = activeTab.history[i]; const frameTarget = settings.translateEnabled ? buildTranslatedPageUrl(t, settings.translateLanguage) : t; updateActiveTab({ navIdx: i, url: t, iframeUrl: frameTarget, loading: true, error: null }); setInput(t); }, [activeTab, settings.translateEnabled, settings.translateLanguage, updateActiveTab]);
  const reload = useCallback(() => { if (activeTab.url) { updateActiveTab({ loading: true }); const c = settings.translateEnabled ? buildTranslatedPageUrl(activeTab.url, settings.translateLanguage) : activeTab.url; updateActiveTab({ iframeUrl: null }); requestAnimationFrame(() => updateActiveTab({ iframeUrl: c })); } }, [activeTab, settings.translateEnabled, settings.translateLanguage, updateActiveTab]);
  const handleProxiedNavigation = useCallback((tabId: string, url: string, title: string) => {
    const pageUrl = restoreOriginalPageUrl(url);
    setTabs((current) => current.map((tab) => {
      if (tab.id !== tabId) return tab;
      const history = tab.history.slice();
      if (history[tab.navIdx] !== pageUrl) {
        const nextHistory = history.slice(0, tab.navIdx + 1);
        nextHistory.push(pageUrl);
        return { ...tab, url: pageUrl, title, history: nextHistory, navIdx: nextHistory.length - 1, loading: false };
      }
      return { ...tab, url: pageUrl, title, loading: false };
    }));
    if (tabId === activeTabId && document.activeElement?.id !== "kara-address-input") setInput(pageUrl);
    setHistory((current) => [{
      url: pageUrl,
      displayUrl: pageUrl.replace(/^https?:\/\//, ""),
      title: title || pageUrl,
      ts: Date.now(),
    }, ...current.filter((entry) => entry.url !== pageUrl)].slice(0, 100));
  }, [activeTabId]);
  const handleRelayChange = useCallback((endpoint: string) => setSettings((current) => ({ ...current, relay: endpoint })), []);
  const handleProxyError = useCallback((tabId: string, message: string) => {
    updateTab(tabId, { loading: false, error: message });
    if (tabId === activeTabId) {
      const now = Date.now();
      recentErrorsRef.current = [...recentErrorsRef.current.filter((time) => now - time < 60000), now];
      if (recentErrorsRef.current.length >= 3) window.dispatchEvent(new CustomEvent("kara:mascot-action", { detail: { action: "sad", duration: 5000 } }));
    }
  }, [activeTabId, updateTab]);
  const handleHome = useCallback(() => { updateActiveTab({ url: null, iframeUrl: null, loading: false, error: null }); setInput(""); setHistoryOpen(false); setStatsOpen(false); }, [updateActiveTab]);
  useEffect(() => { setInput(activeTab.url ?? ""); }, [activeTabId]); // eslint-disable-line

  /* ---------- settings & data ---------- */
  const handleSaveSettings = useCallback((s: Settings) => {
    const translationChanged = s.translateEnabled !== settings.translateEnabled || s.translateLanguage !== settings.translateLanguage;
    setSettings(s);
    if (translationChanged) {
      setTabs((current) => current.map((tab) => {
        if (tab.id !== activeTabId || !tab.url) return tab;
        return { ...tab, iframeUrl: s.translateEnabled ? buildTranslatedPageUrl(tab.url, s.translateLanguage) : tab.url, loading: true, error: null };
      }));
    }
  }, [activeTabId, settings.translateEnabled, settings.translateLanguage]);
  const addShortcut = useCallback((title: string, url: string) => setShortcuts((p) => [...p, { id: uid(), title, url }]), []);
  const removeShortcut = useCallback((id: string) => setShortcuts((p) => p.filter((s) => s.id !== id)), []);
  const addBookmark = useCallback((title: string, url: string) => setBookmarks((p) => [{ id: uid(), title, url, ts: Date.now() }, ...p]), []);
  const removeBookmark = useCallback((id: string) => setBookmarks((p) => p.filter((b) => b.id !== id)), []);
  const openHistoryEntry = useCallback((e: HistoryEntry) => { setHistoryOpen(false); navigateTo(e.url); }, [navigateTo]);
  const removeHistoryEntry = useCallback((idx: number) => setHistory((p) => p.filter((_, i) => i !== idx)), []);
  const clearHistory = useCallback(() => setHistory([]), []);
  const clearBookmarks = useCallback(() => setBookmarks([]), []);
  const importBackup = useCallback((file: BackupFile) => { if (file.history.length > 0) setHistory(file.history); if (file.bookmarks.length > 0) setBookmarks(file.bookmarks); }, []);

  const addCustomEngine = useCallback((name: string, url: string) => {
    const id = `custom-${uid()}`;
    let host = "custom";
    try { host = new URL(url.replace("%s", "test")).hostname.replace(/^www\./, ""); } catch {}
    setCustomEngines((p) => [...p, { id, name, searchUrl: url, host, custom: true }]);
  }, []);
  const removeCustomEngine = useCallback((id: string) => setCustomEngines((p) => p.filter((e) => e.id !== id)), []);

  /* ---------- custom palettes ---------- */
  const addPalette = useCallback((name: string, accent: string, accentBright: string, accentHover: string, gradFrom: string, gradTo: string) => {
    const id = `palette-${uid()}`;
    setCustomPalettes((p) => [...p, { id, name, accent, accentBright, accentHover, gradFrom, gradTo }]);
  }, []);
  const removePalette = useCallback((id: string) => { setCustomPalettes((p) => p.filter((x) => x.id !== id)); setSettings((s) => s.customPaletteId === id ? { ...s, customPaletteId: null } : s); }, []);
  const selectPalette = useCallback((id: string | null) => setSettings((s) => ({ ...s, customPaletteId: id })), []);

  /* ---------- blocklist management ---------- */
  const addBlockedDomain = useCallback((domain: string) => setStats((s) => s.customBlocklist.includes(domain) ? s : { ...s, customBlocklist: [...s.customBlocklist, domain] }), []);
  const removeBlockedDomain = useCallback((domain: string) => setStats((s) => ({ ...s, customBlocklist: s.customBlocklist.filter((d) => d !== domain) })), []);
  const allowDomain = useCallback((domain: string) => setStats((s) => s.allowedDomains.includes(domain) ? s : { ...s, allowedDomains: [...s.allowedDomains, domain] }), []);
  const removeAllowed = useCallback((domain: string) => setStats((s) => ({ ...s, allowedDomains: s.allowedDomains.filter((d) => d !== domain) })), []);

  /* ---------- speed test ---------- */
  const handleSpeedTest = useCallback((result: SpeedTestResult) => { setSpeedTests(saveSpeedTest(result)); }, []);

  const resetAll = useCallback(async () => {
    setHistory([]); setBookmarks([]); setShortcuts([]); setEncryptedVault(null); setVaultEntries(null);
    setCustomEngines([]); setCustomPalettes([]);
    setStats({ bytesDownloaded: 0, requestsMade: 0, blockedRequests: 0, sessionStart: Date.now(), speedSamples: [], recentBlocks: [], customBlocklist: [], allowedDomains: [] });
    setSpeedTests([]);
    try {
      if ("caches" in window) {
        const cacheNames = await window.caches.keys();
        await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
      }
    } catch (error) { console.warn("[Kara] Could not clear every Cache Storage entry.", error); }
    try {
      const registrations = await navigator.serviceWorker?.getRegistrations();
      await Promise.all((registrations ?? []).map((registration) => registration.unregister()));
    } catch (error) { console.warn("[Kara] Could not unregister every service worker.", error); }
    try {
      const idb = indexedDB as IDBFactory & { databases?: () => Promise<Array<{ name?: string | null }>> };
      const databases = await idb.databases?.();
      await Promise.all((databases ?? []).map((database) => {
        if (!database.name) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const request = indexedDB.deleteDatabase(database.name!);
          request.onsuccess = () => resolve();
          request.onerror = () => resolve();
          request.onblocked = () => resolve();
        });
      }));
    } catch (error) { console.warn("[Kara] Could not enumerate or clear every IndexedDB database.", error); }
    try { localStorage.clear(); } catch {}
    try { sessionStorage.clear(); } catch {}
    window.location.reload();
  }, []);

  /* ---------- vault ---------- */
  const handleVaultChange = useCallback((v: EncryptedVault | null) => setEncryptedVault(v), []);
  const handleEntriesChange = useCallback((e: VaultEntry[] | null) => setVaultEntries(e), []);
  const handleAutofill = useCallback((e: VaultEntry) => { setAutofillPayload({ username: e.username, password: e.password, nonce: Date.now() }); setVaultOpen(false); }, []);

  /* ---------- derived ---------- */
  const proxied = activeTab.url ? (() => { try { return new URL(activeTab.url).origin !== window.location.origin; } catch { return true; } })() : false;
  const blockedDomains = [...TRACKER_DOMAINS.filter((domain) => !stats.allowedDomains.includes(domain)), ...stats.customBlocklist];
  const canGoBack = activeTab.navIdx > 0;
  const canGoForward = activeTab.navIdx < activeTab.history.length - 1;
  const showStartPage = !activeTab.iframeUrl && !activeTab.error && !statsOpen;
  const mascotByTheme: Record<string, string> = { red: "kara", blue: "bert", green: "emily", amber: "amber", violet: "james", black: "lyte" };
  const activeMascot = selectedPal === "theme" ? (mascotByTheme[settings.themeColor] ?? "kara") : selectedPal;

  return (
    <div className="h-screen flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)] overflow-hidden">
      <header className="flex items-center gap-2 px-3 py-2.5 border-b shrink-0" style={{ borderColor: "var(--border-primary)", background: "var(--bg-base)" }}>
        <button onClick={handleBrandTap} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--btn-hover)] transition shrink-0" aria-label="Home">
          <span className="w-7 h-7 rounded-lg overflow-hidden flex items-center justify-center shadow-lg" style={{ background: "var(--accent-grad-from)", boxShadow: "0 4px 12px var(--accent-shadow)" }}>
            <img src={defaultLogo} alt="Kara" className="w-full h-full object-cover" />
          </span>
          <span className="text-sm font-bold tracking-tight hidden sm:block">Kara Chroma's Proxy</span>
        </button>
        <AddressBar value={input} loading={activeTab.loading} canGoBack={canGoBack} canGoForward={canGoForward} onChange={setInput} onSubmit={(v) => navigateTo(v)} onBack={goBack} onForward={goForward} onReload={reload} proxied={proxied} searchEngine={searchEngine} />
        <div className="flex items-center gap-0.5 shrink-0">
          <IconButton label="Web inspector" onClick={() => { setInspectorOpen((open) => !open); setStatsOpen(false); setHistoryOpen(false); }}><Bug size={18} className={inspectorOpen ? "text-[var(--accent)]" : ""} /></IconButton>
          <IconButton label="History" onClick={() => { setHistoryOpen((o) => !o); setStatsOpen(false); }}><Clock size={18} className={historyOpen ? "text-[var(--accent)]" : ""} /></IconButton>
          <IconButton label="Settings" onClick={() => setSettingsOpen(true)}><SettingsIcon size={18} /></IconButton>
        </div>
      </header>

      <TabBar tabs={tabs} activeTabId={activeTabId} onSelect={selectTab} onClose={closeTab} onNew={newTab} />
      {showStartPage && !historyOpen ? (
        <StartPage logo={defaultLogo} shortcuts={shortcuts} bookmarks={bookmarks} onLaunch={(u) => navigateTo(u)} onAddShortcut={addShortcut} onRemoveShortcut={removeShortcut} onAddBookmark={addBookmark} onRemoveBookmark={removeBookmark} onShowHelp={() => setHelpOpen(true)} />
      ) : statsOpen ? (
        <StatsDashboard stats={stats} history={history} relay={settings.relay} speedTests={speedTests} onSpeedTest={handleSpeedTest} onAddBlockedDomain={addBlockedDomain} onRemoveBlockedDomain={removeBlockedDomain} onAllowDomain={allowDomain} onRemoveAllowed={removeAllowed} onClose={() => setStatsOpen(false)} />
      ) : historyOpen ? (
        <HistoryPanel open={historyOpen} history={history} onOpen={openHistoryEntry} onRemove={removeHistoryEntry} onClear={clearHistory} onClose={() => setHistoryOpen(false)} />
      ) : null}

      {tabs.map((tab) => (
        <ProxyView key={tab.id} iframeUrl={tab.iframeUrl} relay={settings.relay} relayToken={settings.relayToken} blockTrackers={settings.blockTrackers} blockedDomains={blockedDomains} loading={tab.loading} error={tab.error} hidden={tab.id !== activeTabId || showStartPage || statsOpen || historyOpen} onLoad={() => { updateTab(tab.id, { loading: false }); if (tab.id === activeTabId) window.dispatchEvent(new CustomEvent("kara:mascot-action", { detail: { action: "happy", duration: 2500 } })); }} onError={(message) => handleProxyError(tab.id, message)} onHome={() => { updateTab(tab.id, { url: null, iframeUrl: null, loading: false, error: null }); if (tab.id === activeTabId) setInput(""); }} onNavigate={(url, title) => handleProxiedNavigation(tab.id, url, title)} onRelayChange={handleRelayChange} autofillPayload={tab.id === activeTabId ? autofillPayload : null} inspectorOpen={tab.id === activeTabId && inspectorOpen} onCloseInspector={() => setInspectorOpen(false)} />
      ))}

      <SettingsPage defaultLogo={defaultLogo} onDefaultLogoChange={setDefaultLogo} open={settingsOpen} settings={settings} history={history} bookmarks={bookmarks} vault={encryptedVault} customEngines={customEngines} stats={stats} onPreviewFavicon={(url) => applyTabFavicon(url, defaultLogo)} customPalettes={customPalettes} onAddPalette={addPalette} onRemovePalette={removePalette} onSelectPalette={selectPalette} onClose={() => setSettingsOpen(false)} onSave={handleSaveSettings} onClearHistory={clearHistory} onClearBookmarks={clearBookmarks} onResetAll={resetAll} onImportBackup={importBackup} onOpenVault={() => { setSettingsOpen(false); setVaultOpen(true); }} onAddEngine={addCustomEngine} onRemoveEngine={removeCustomEngine} onOpenStats={() => { setSettingsOpen(false); setStatsOpen(true); }} />

      <ProxyPal enabled={palsUnlocked && proxyPalsEnabled} mascot={activeMascot} action={mascotAction} />
      {palsUnlocked && palPickerOpen && <div className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-black/70 p-4"><section className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl" style={{ background: "var(--bg-base)", borderColor: "var(--border-primary)" }}><div className="flex items-center justify-between mb-4"><h2 className="font-bold text-lg">Proxy Pals</h2><button onClick={() => setPalPickerOpen(false)} aria-label="Close">✕</button></div><label className="block text-sm mb-2">Choose your companion</label><select className="w-full rounded-lg p-3 mb-4" value={selectedPal} onChange={(e) => setSelectedPal(e.target.value)}><option value="theme">Follow current theme</option><option value="kara">Kara · Crimson</option><option value="bert">Bert · Azure</option><option value="emily">Emily · Emerald</option><option value="amber">Amber · Amber</option><option value="james">James · Violet</option><option value="lyte">Lyte</option></select><label className="flex items-center gap-2 text-sm mb-4"><input type="checkbox" checked={proxyPalsEnabled} onChange={(e) => setProxyPalsEnabled(e.target.checked)} /> Show my Proxy Pal</label><p className="text-xs mb-4" style={{ color: "var(--text-muted)" }}>Your companion can be dragged around the screen. Your choice is saved on this device.</p><button className="w-full rounded-lg p-2.5 font-semibold" style={{ background: "var(--accent)", color: "white" }} onClick={() => setPalPickerOpen(false)}>Done</button></section></div>}

      <VaultPanel open={vaultOpen} encryptedVault={encryptedVault} onClose={() => setVaultOpen(false)} onVaultChange={handleVaultChange} entries={vaultEntries} onEntriesChange={handleEntriesChange} onAutofill={handleAutofill} />
      <DeployHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      <footer className="flex items-center justify-between px-4 py-1.5 border-t text-[11px] text-[var(--text-muted)] shrink-0" style={{ borderColor: "var(--border-primary)", background: "var(--bg-base)" }}>
        <span className="flex items-center gap-1.5">
          {proxied ? (<><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" style={{ boxShadow: "0 0 6px rgba(52,211,153,0.5)" }} /> Relayed</>)
          : activeTab.iframeUrl ? (<><span className="w-1.5 h-1.5 rounded-full bg-amber-400" /> Direct</>)
          : (<><span className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--accent)" }} /> Idle</>)}
        </span>
        <span className="hidden sm:flex items-center gap-3">
          <span>{tabs.length} {tabs.length === 1 ? "tab" : "tabs"}</span><span className="opacity-40">·</span>
          {vaultEntries && <><span className="text-[var(--accent-bright)] opacity-60">Vault unlocked</span><span className="opacity-40">·</span></>}
          <span className="text-[var(--accent-bright)] opacity-60">Search: {searchEngine.name}</span><span className="opacity-40">·</span>
          <span className="truncate max-w-[24vw]">Relay: {settings.relay.includes("demo") ? "demo" : "yours"}</span>
        </span>
      </footer>
    </div>
  );
}

function IconButton({ children, label, onClick }: { children: React.ReactNode; label: string; onClick: () => void }) {
  return <button onClick={onClick} aria-label={label} className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--btn-hover)] transition">{children}</button>;
}

export default App;
