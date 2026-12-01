import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Home, Globe, RefreshCw } from "lucide-react";
import type { Frame } from "@mercuryworkshop/scramjet-controller";
import SiteInspector from "@/proxy/SiteInspector";
import {
  createKaraFrame,
  getScramjetController,
  type KaraFilterConfig,
} from "@/proxy/scramjet";

interface ProxyViewProps {
  iframeUrl: string | null;
  relay: string;
  relayToken: string;
  blockTrackers: boolean;
  blockedDomains: string[];
  loading: boolean;
  error: string | null;
  hidden?: boolean;
  onLoad: () => void;
  onError: (message: string) => void;
  onHome: () => void;
  onNavigate: (url: string, title: string) => void;
  onRelayChange: (endpoint: string) => void;
  autofillPayload: { username: string; password: string; nonce: number } | null;
  inspectorOpen: boolean;
  onCloseInspector: () => void;
}

const PROXY_ERROR_PATTERNS = [
  /internal service network error/i,
  /internal server error/i,
  /network error/i,
  /err_(?:connection|name|network|timed|address|proxy|tunnel)/i,
  /502 bad gateway/i,
  /503 service unavailable/i,
  /504 gateway timeout/i,
  /upstream connect error/i,
  /connection (?:refused|reset|timed out|failed)/i,
  /failed to fetch/i,
  /could not connect to (?:the )?(?:server|host|relay)/i,
];

export default function ProxyView({
  iframeUrl,
  relay,
  relayToken,
  blockTrackers,
  blockedDomains,
  loading,
  error,
  hidden = false,
  onLoad,
  onError,
  onHome,
  onNavigate,
  onRelayChange,
  autofillPayload,
  inspectorOpen,
  onCloseInspector,
}: ProxyViewProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const callbacksRef = useRef({ onError, onRelayChange, onNavigate, onLoad });
  callbacksRef.current = { onError, onRelayChange, onNavigate, onLoad };
  const frameRef = useRef<Frame | null>(null);
  const filterConfigRef = useRef<KaraFilterConfig>({
    enabled: blockTrackers,
    blockedDomains,
  });
  const latestUrlRef = useRef(iframeUrl);
  const [slowLoad, setSlowLoad] = useState(false);
  const [relayStatus, setRelayStatus] = useState("");

  filterConfigRef.current = { enabled: blockTrackers, blockedDomains };
  latestUrlRef.current = iframeUrl;

  const handleIframeLoad = () => {
    // Scramjet's iframe load event can fire for its bootstrap document before
    // the requested site has loaded. Only direct same-origin pages may use this
    // event as a successful-load signal; proxied navigation is tracked by the
    // Scramjet URL lifecycle callback.
    try {
      const doc = iframeRef.current?.contentDocument;
      const current = iframeRef.current?.src;
      if (doc) {
        const pageText = (doc.title || "") + "\n" + (doc.body?.innerText || doc.body?.textContent || "").slice(0, 12000);
        const matchedError = PROXY_ERROR_PATTERNS.find((pattern) => pattern.test(pageText));
        if (matchedError) {
          const message = pageText.split("\n").map((line) => line.trim()).find((line) => matchedError.test(line)) || "The proxy connection failed.";
          callbacksRef.current.onError(message.slice(0, 300));
          return;
        }
      }
      if (current && new URL(current, window.location.href).origin === window.location.origin) {
        callbacksRef.current.onLoad();
      }
    } catch {
      // Cross-origin documents are expected for direct navigations.
      callbacksRef.current.onLoad();
    }
  };

  useEffect(() => {
    const handleFailover = (event: Event) => {
      const detail = (event as CustomEvent<{ endpoint?: string }>).detail;
      if (detail?.endpoint) callbacksRef.current.onRelayChange(detail.endpoint);
    };
    window.addEventListener("kara:wisp-failover", handleFailover);
    return () => window.removeEventListener("kara:wisp-failover", handleFailover);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const relayProbeAbort = new AbortController();

    const navigate = async () => {
      if (!iframeUrl || !iframeRef.current) return;

      let target: URL;
      try {
        target = new URL(iframeUrl);
      } catch {
        callbacksRef.current.onError("That address is not a valid URL.");
        return;
      }

      if (target.origin === window.location.origin) {
        iframeRef.current.src = target.href;
        return;
      }

      try {
      // Start with the selected relay. The transport recovery layer can fail over to a configured backup if it becomes unavailable.
      const selectedRelay = relay.trim();
      if (!selectedRelay) throw new Error("No Wisp relay is selected. Choose a server in Settings.");
      setRelayStatus("Connecting to selected Wisp server…");
      const connectedController = await getScramjetController(selectedRelay, relayToken);
      if (cancelled || !iframeRef.current) return;
      if (!frameRef.current) {
        frameRef.current = createKaraFrame(
          connectedController,
          iframeRef.current,
          () => filterConfigRef.current,
          (url) => {
            let title = "";
            try {
              title = iframeRef.current?.contentDocument?.title || "";
            } catch {
              // The document may be transitioning between proxied pages.
            }
            if (!title) {
              try { title = new URL(url).hostname; } catch { title = "Loading page"; }
            }
            callbacksRef.current.onNavigate(url, title);
          }
        );
      }
      const latestUrl = latestUrlRef.current;
      if (!latestUrl) return;
      const latest = new URL(latestUrl);
      if (latest.origin === window.location.origin) iframeRef.current.src = latest.href;
      else frameRef.current.go(latest.href);
      setRelayStatus("");
      setRelayStatus("");
      } catch (cause) {
        if (!cancelled) {
          setRelayStatus("");
          callbacksRef.current.onError(cause instanceof Error ? cause.message : "Could not initialize Scramjet.");
        }
      }
    };

    void navigate();
    return () => {
      cancelled = true;
      relayProbeAbort.abort();
    };
  }, [iframeUrl, relay, relayToken]);

  // Scramjet's URL watcher reports real navigations, SPA history changes,
  // and hash changes directly. No iframe URL parsing or polling is needed.

  useEffect(() => {
    setSlowLoad(false);
    if (!loading) return;
    const timer = window.setTimeout(() => setSlowLoad(true), 12000);
    return () => window.clearTimeout(timer);
  }, [loading, iframeUrl]);

  useEffect(() => {
    if (!autofillPayload || !iframeRef.current) return;
    const iframe = iframeRef.current;
    const send = () => {
      try {
        iframe.contentWindow?.postMessage(
          { type: "kara-autofill", ...autofillPayload },
          "*"
        );
      } catch {}
    };
    send();
    const timer = window.setTimeout(send, 800);
    return () => window.clearTimeout(timer);
  }, [autofillPayload]);

  return (
    <div className={`flex-1 relative bg-[var(--bg-base)] ${hidden ? "hidden" : ""}`}>
      {error ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-[var(--bg-base)]">
          <div className="max-w-md text-center">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: "var(--accent-glow)", border: "1px solid var(--accent-soft)" }}>
              <AlertTriangle size={26} className="text-[var(--accent)]" />
            </div>
            <h3 className="text-lg font-semibold text-[var(--text-primary)] mb-1">Couldn't load that page</h3>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed mb-4">{error}</p>
            <button onClick={onHome} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition" style={{ background: "var(--bg-surface)", color: "var(--text-primary)" }}>
              <Home size={15} /> Start over
            </button>
          </div>
        </div>
      ) : !iframeUrl ? (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-[var(--bg-base)]">
          <div className="max-w-md text-center">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: "var(--accent-glow)", border: "1px solid var(--accent-soft)", boxShadow: "0 0 16px var(--accent-glow)" }}>
              <Globe size={26} className="text-[var(--accent)]" />
            </div>
            <h3 className="text-lg font-semibold text-[var(--text-primary)] mb-1">Browse the web privately</h3>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Type a URL or search above. Pages load through your Wisp relay, hiding your IP from the site you visit.
            </p>
          </div>
        </div>
      ) : null}

      {loading && iframeUrl && !error && (
        <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none" style={{ background: "var(--bg-base)" }}>
          <div className="text-center">
            <Loader2 size={28} className="text-[var(--accent)] animate-spin mx-auto" />
            {relayStatus && <p className="mt-3 text-xs text-[var(--text-muted)] flex items-center justify-center gap-1.5"><RefreshCw size={12} className="animate-spin" />{relayStatus}</p>}
            {slowLoad && !relayStatus && <p className="mt-3 text-xs text-[var(--text-muted)]">Still loading. The site or relay may be slow.</p>}
          </div>
        </div>
      )}

      <iframe
        ref={iframeRef}
        onLoad={handleIframeLoad}
        title="Browsing session"
        className="w-full h-full bg-black"
        style={{ display: iframeUrl && !error ? "block" : "none" }}
        sandbox="allow-same-origin allow-forms allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation allow-storage-access-by-user-activation allow-top-navigation-by-user-activation allow-top-navigation-to-custom-protocols"
        allow="accelerometer; autoplay; clipboard-read; clipboard-write; encrypted-media; fullscreen; geolocation; microphone; camera; payment; picture-in-picture"
        referrerPolicy="no-referrer"
      />
      <SiteInspector iframeRef={iframeRef} open={inspectorOpen && Boolean(iframeUrl) && !error} onClose={onCloseInspector} />
    </div>
  );
}
