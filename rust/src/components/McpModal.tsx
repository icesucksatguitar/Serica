import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ExternalLink, FileText, RefreshCw, Square, TriangleAlert, X } from 'lucide-react';
import type { LocalAiChunk, LocalAiScan, LocalAiStart, LocalRuntimeStart, PageText } from '../adapter/tauriBridge';
import { appIcon } from '../shared/appIcons';
import { summaryPrompt, type PreferredAi } from '../shared/pageSummary';
import { McpConnectCard } from './McpConnectCard';
import { waveMask } from './Silk';
import { TabState } from '../types';
import { layoutStore } from '../layout/store';
import '../styles/ai.css';

type McpTab = 'assistants' | 'local' | 'tools';

interface McpModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab?: TabState;
  onNavigate?: (url: string) => void;
  initialTab?: McpTab;
  /** Unused: assistant pages share the active profile's storage in the Rust tab host. */
  partition?: string;
  /** Settings › AI: the assistant shown, and the address of a custom one. */
  preferredAi?: PreferredAi;
  preferredAiUrl?: string;
  onPreferredAi?: (id: PreferredAi) => void;
  /** A page summary asked for (Ctrl+Shift+S, or a page load in automatic mode); taken once. */
  summaryRequest?: { auto: boolean } | null;
  onSummaryTaken?: () => void;
}

interface Assistant {
  id: string;
  name: string;
  url: string;
  /** Who receives what is sent to it. */
  company: string;
}

const ASSISTANTS: Assistant[] = [
  { id: 'claude', name: 'Claude', url: 'https://claude.ai', company: 'Anthropic' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com', company: 'OpenAI' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com', company: 'Google' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com', company: 'DeepSeek' },
  { id: 'perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai', company: 'Perplexity' },
];

const AI_TABS = [
  ['assistants', 'Assistants'],
  ['local', 'Local'],
  ['tools', 'Agents'],
] as const;

const WIDTH_KEY = 'serica_ai_panel_width';
const MIN_W = 360;
const MAX_W = 760;

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** The page given with this message: shown as its title, sent as its text. */
  page?: { title: string; url: string; text: string; truncated: boolean };
}

/** What a model is given for a message that comes with a page. */
const withPage = (m: ChatMessage) =>
  m.page
    ? `Here is the text of the web page I'm reading, "${m.page.title}" (${m.page.url})${m.page.truncated ? ', cut short to fit' : ''}:\n\n${m.page.text}\n\n---\n\n${m.content}`
    : m.content;

const words = (n: number) => `${Math.max(1, Math.round(n / 6)).toLocaleString()} words`;

/** True for a tab whose page can be read: a web page, not a Serica page. */
const isWebPage = (t?: TabState) => !!t?.url && /^https?:/i.test(t.url);

/**
 * The assistant's page: a native WebView2 view owned by the Rust tab host,
 * kept on this element's rectangle. It opens once the panel has finished
 * sliding in, and closes as soon as the panel starts to leave, so a native
 * view never sits over the panel's motion.
 */
const NativeAssistantFrame: React.FC<{ url: string; live: boolean }> = ({ url, live }) => {
  const ref = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const off = window.serica?.onAssistantReady?.(() => setReady(true));
    return () => off?.();
  }, []);

  useEffect(() => {
    if (!live) {
      setReady(false);
      return;
    }
    let alive = true;
    // Hands the prewarmed assistant webview its rectangle once the drawer has
    // finished coming in (after the page freeze and the slide), never during it.
    const open = () => {
      const el = ref.current;
      if (!el || !alive) return;
      const r = el.getBoundingClientRect();
      void window.serica?.assistantOpen?.(url, r.left, r.top, r.width, r.height).then(() => {
        if (alive) opened.current = true;
      });
    };
    const host = ref.current?.closest('.presence');
    if (!host || host.hasAttribute('data-entered')) open();
    else host.addEventListener('presence-entered', open, { once: true });
    return () => {
      alive = false;
      host?.removeEventListener('presence-entered', open);
    };
  }, [url, live]);

  useEffect(() => {
    if (live) return;
    if (opened.current) {
      opened.current = false;
      void window.serica?.assistantClose?.();
    }
  }, [live]);

  useEffect(() => {
    // Follows the element when it changes size (the panel is resized, the
    // window too) or the layout moves it (top bar, a right-hand sidebar).
    // Not once a frame: a per-frame rect read kept the main thread busy and
    // sent bounds every frame of the drawer's motion.
    const el = ref.current;
    if (!el) return;
    let last = '';
    let raf = 0;
    const sync = () => {
      raf = 0;
      if (!opened.current) return;
      const r = el.getBoundingClientRect();
      const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
      if (key === last) return;
      last = key;
      void window.serica?.assistantBounds?.(r.left, r.top, r.width, r.height);
    };
    // After the render a change causes (CSS variables are set in layout effects).
    const later = () => {
      if (!raf) raf = requestAnimationFrame(sync);
    };
    const ro = new ResizeObserver(later);
    ro.observe(el);
    window.addEventListener('resize', later);
    const off = layoutStore.subscribe(later);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', later);
      off();
      cancelAnimationFrame(raf);
      opened.current = false;
      void window.serica?.assistantClose?.();
    };
  }, []);

  return (
    <div ref={ref} className="ai-frame-slot">
      {!ready && (
        <span className="ai-frame-loading">
          <img src={appIcon(new URL(url).hostname)} alt="" width={28} height={28} />
        </span>
      )}
    </div>
  );
};

const RUNTIMES: { key: keyof LocalAiStart; name: string; site: string }[] = [
  { key: 'ollama', name: 'Ollama', site: 'https://ollama.com/download' },
  { key: 'lmstudio', name: 'LM Studio', site: 'https://lmstudio.ai/download' },
];

/** What happened to each runtime when the tab opened, said plainly. */
const RuntimeReport: React.FC<{ starting: boolean; result: LocalAiStart | null; onNavigate?: (url: string) => void }> = ({ starting, result, onNavigate }) => {
  if (starting) {
    return (
      <div className="ai-runtime-report" role="status">
        <p className="ai-runtime-line">
          <RefreshCw size={13} className="spin" aria-hidden="true" />
          Starting Ollama and LM Studio if they're installed…
        </p>
      </div>
    );
  }
  if (!result) return null;
  const lines = RUNTIMES.map(({ key, name, site }) => {
    const r: LocalRuntimeStart = result[key];
    if (r.state === 'running') return null;
    if (r.state === 'started') {
      return (
        <p key={key} className="ai-runtime-line ok">
          <Check size={13} aria-hidden="true" />
          Started {name}.
        </p>
      );
    }
    if (r.state === 'missing') {
      return (
        <p key={key} className="ai-runtime-line">
          <span className="ai-runtime-mark" aria-hidden="true" />
          <span>
            {name} isn't installed.{' '}
            <button type="button" className="ai-link" onClick={() => onNavigate?.(site)}>
              Get {name}
            </button>
          </span>
        </p>
      );
    }
    return (
      <p key={key} className="ai-runtime-line bad">
        <TriangleAlert size={13} aria-hidden="true" />
        <span>
          Couldn't start {name}. {r.detail}
        </span>
      </p>
    );
  }).filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <div className="ai-runtime-report" role="status" aria-live="polite">
      {lines}
    </div>
  );
};

/**
 * The AI panel, docked on the right: assistants (signed in as you, in a
 * real page), local models (Ollama, LM Studio), and the MCP endpoint that
 * lets agents use Serica. The width can be dragged from the left edge.
 */
export const McpModal: React.FC<McpModalProps> = ({
  isOpen,
  onClose,
  activeTab,
  onNavigate,
  initialTab,
  preferredAi = 'claude',
  preferredAiUrl = '',
  onPreferredAi,
  summaryRequest,
  onSummaryTaken,
}) => {
  const [tab, setTab] = useState<McpTab>(initialTab || 'assistants');
  useEffect(() => {
    if (initialTab && isOpen) setTab(initialTab);
  }, [initialTab, isOpen]);

  const customHost = preferredAiUrl ? new URL(preferredAiUrl).hostname : '';
  const choices: Assistant[] = customHost ? [...ASSISTANTS, { id: 'custom', name: customHost, url: preferredAiUrl, company: customHost }] : ASSISTANTS;
  const assistant = choices.find((a) => a.id === preferredAi) ?? ASSISTANTS[0];
  const pickAssistant = (id: string) => onPreferredAi?.(id as PreferredAi);

  // ---- Width: dragged from the left edge, remembered.
  const [width, setWidth] = useState(() => {
    try {
      const v = Number(localStorage.getItem(WIDTH_KEY));
      return Number.isFinite(v) && v >= MIN_W ? Math.min(MAX_W, v) : 440;
    } catch {
      return 440;
    }
  });
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const onEdgeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, w: width };
    setResizing(true);
  };
  const onEdgeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setWidth(Math.max(MIN_W, Math.min(Math.min(MAX_W, window.innerWidth - 80), d.w + (d.x - e.clientX))));
  };
  const onEdgeUp = useCallback(() => {
    if (!drag.current) return;
    drag.current = null;
    setResizing(false);
    try {
      localStorage.setItem(WIDTH_KEY, String(Math.round(width)));
    } catch {
      // Not kept in a private window.
    }
  }, [width]);
  useEffect(() => {
    window.addEventListener('blur', onEdgeUp);
    return () => window.removeEventListener('blur', onEdgeUp);
  }, [onEdgeUp]);

  // ---- Local models
  const [scanning, setScanning] = useState(false);
  const [ollama, setOllama] = useState(false);
  const [lmStudio, setLmStudio] = useState(false);
  const [models, setModels] = useState<{ name: string; runtime: 'ollama' | 'lmstudio' }[]>([]);
  const [model, setModel] = useState('');
  // Starting the runtimes each time the tab opens, and how that went.
  const [starting, setStarting] = useState(false);
  const [startResult, setStartResult] = useState<LocalAiStart | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);
  // Giving the local model the page being read, and what went wrong if it couldn't be read.
  const [includePage, setIncludePage] = useState(false);
  const [pageError, setPageError] = useState('');

  // The backend reaches Ollama and LM Studio: a page's own requests carry
  // Serica's origin, which Ollama refuses (403) and LM Studio blocks.
  const scan = useCallback(async (retries = 0) => {
    setScanning(true);
    try {
      let s: LocalAiScan | undefined = await window.serica?.localAiScan?.();
      // A runtime that was only just started can miss the first look.
      for (let i = 0; i < retries && !s?.models?.length; i++) {
        await new Promise((r) => window.setTimeout(r, 1500));
        s = await window.serica?.localAiScan?.();
      }
      setOllama(!!s?.ollama);
      setLmStudio(!!s?.lmstudio);
      const found = s?.models ?? [];
      setModels(found);
      setModel((cur) => (cur && found.some((m) => m.name === cur) ? cur : found[0]?.name || ''));
    } finally {
      setScanning(false);
    }
  }, []);

  // The reply being written arrives in pieces, tagged with its request id.
  const replyId = useRef<string | null>(null);
  const base = useRef<ChatMessage[]>([]);
  const reply = useRef('');
  useEffect(() => {
    const off = window.serica?.onLocalAi?.((c: LocalAiChunk) => {
      if (c.id !== replyId.current) return;
      if (c.delta) reply.current += c.delta;
      if (c.done) {
        if (c.error) reply.current = reply.current ? `${reply.current}\n\n(${c.error})` : c.error;
        replyId.current = null;
        setGenerating(false);
      }
      setMessages([...base.current, { role: 'assistant', content: reply.current }]);
      if (c.done) requestAnimationFrame(() => chatEnd.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }));
    });
    return () => off?.();
  }, []);
  // Opening the tab starts Ollama and LM Studio when they are installed but
  // not running, then looks for their models.
  const startAndScan = useCallback(async () => {
    setStarting(true);
    let justStarted = false;
    try {
      const r = await window.serica?.localAiStart?.();
      if (r) setStartResult(r);
      justStarted = r?.ollama?.state === 'started' || r?.lmstudio?.state === 'started';
    } catch {
      setStartResult(null);
    } finally {
      setStarting(false);
    }
    await scan(justStarted ? 3 : 0);
  }, [scan]);
  useEffect(() => {
    if (isOpen && tab === 'local') void startAndScan();
  }, [isOpen, tab, startAndScan]);

  const send = async () => {
    const text = input.trim();
    if (!text || generating || !model) return;
    const runtime = models.find((m) => m.name === model)?.runtime ?? 'ollama';
    let page: ChatMessage['page'];
    if (includePage && isWebPage(activeTab)) {
      try {
        const p = await window.serica?.readPageText?.(activeTab!.id);
        if (p) page = { title: p.title, url: p.url, text: p.text, truncated: p.truncated };
      } catch (err) {
        setPageError(String(err));
        return;
      }
    }
    setPageError('');
    const next: ChatMessage[] = [...messages, { role: 'user', content: text, page }];
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    base.current = next;
    reply.current = '';
    replyId.current = id;
    setMessages([...next, { role: 'assistant', content: '' }]);
    setInput('');
    setGenerating(true);
    requestAnimationFrame(() => chatEnd.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }));
    const payload = next.map((m) => ({ role: m.role, content: withPage(m) }));
    void window.serica?.localAiChat?.(id, runtime, model, payload).catch((err: unknown) => {
      if (replyId.current !== id) return;
      replyId.current = null;
      setGenerating(false);
      setMessages([...next, { role: 'assistant', content: `Couldn’t start: ${String(err)}` }]);
    });
  };
  const stop = () => {
    const id = replyId.current;
    if (id) void window.serica?.localAiStop?.(id);
  };

  // ---- Agents (MCP): calls made through the endpoint
  const [logs, setLogs] = useState<any[]>([]);
  useEffect(() => {
    if (!isOpen || tab !== 'tools') return;
    const load = () => void window.serica?.getMcpLogs?.().then((l: any[]) => setLogs(l || []));
    load();
    const t = window.setInterval(load, 1500);
    return () => window.clearInterval(t);
  }, [isOpen, tab]);
  // ---- Assistants: putting the page's text in the assistant's message box.
  const [pageNote, setPageNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [addingPage, setAddingPage] = useState(false);
  useEffect(() => setPageNote(null), [assistant.id, activeTab?.id]);
  // ---- Page summary (Settings › AI › Send page summary)
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const summarize = async (auto: boolean) => {
    // What happened is told on the Assistants tab, wherever the shortcut was pressed.
    const tell = (ok: boolean, text: string) => {
      if (auto) return;
      setTab('assistants');
      setPageNote({ ok, text });
    };
    if (!isWebPage(activeTab)) return tell(false, 'Open a web page to summarize it.');
    if (preferredAi !== 'ollama') tell(true, 'Reading the page…');
    let p: PageText | undefined;
    try {
      p = await window.serica?.readPageText?.(activeTab!.id);
    } catch (err) {
      return tell(false, String(err));
    }
    if (!p || !alive.current) return;
    if (auto && p.password) {
      setPageNote({ ok: false, text: 'No automatic summary here: the page has a password field.' });
      return;
    }
    if (preferredAi === 'ollama') {
      setTab('local');
      setIncludePage(true);
      setInput(p.selection ? 'Summarize the text I selected on this page.' : 'Summarize this page.');
      return;
    }
    setTab('assistants');
    // The assistant's page may still be opening; its message box comes with it.
    const prompt = summaryPrompt(p);
    for (let i = 0; i < 30 && alive.current; i++) {
      if (await window.serica?.assistantInsertText?.(prompt)) {
        setPageNote({ ok: true, text: `Put a summary request for this page in ${assistant.name}'s message box. Nothing is sent until you send it there.` });
        return;
      }
      await new Promise((r) => window.setTimeout(r, 500));
    }
    if (alive.current) setPageNote({ ok: false, text: `${assistant.name} has no message box open. Sign in to ${assistant.name} below, then press Ctrl+Shift+S again.` });
  };
  useEffect(() => {
    if (!summaryRequest) return;
    onSummaryTaken?.();
    void summarize(summaryRequest.auto);
    // Runs once per request: App clears it when taken.
  }, [summaryRequest]);

  const addPage = async () => {
    if (!isWebPage(activeTab) || addingPage) return;
    setAddingPage(true);
    try {
      const p: PageText | undefined = await window.serica?.readPageText?.(activeTab!.id);
      if (!p) return;
      const what = p.selection ? 'Text I selected on' : 'The text of';
      const put = await window.serica?.assistantInsertText?.(
        `${what} "${p.title}" (${p.url})${p.truncated ? ', cut short to fit' : ''}:\n\n${p.text}\n\n---\n\n`,
      );
      if (!put) {
        setPageNote({ ok: false, text: `${assistant.name} has no message box open. Sign in to ${assistant.name} below, then add the page again.` });
        return;
      }
      setPageNote({
        ok: true,
        text: `Added ${p.selection ? 'your selection' : p.truncated ? `the first ${words(p.text.length).replace(' words', '')} of ${words(p.chars)}` : words(p.text.length)} to ${assistant.name}'s message box. Nothing is sent until you send it there.`,
      });
    } catch (err) {
      setPageNote({ ok: false, text: String(err) });
    } finally {
      setAddingPage(false);
    }
  };

  return (
    <>
      <div className="mcp-drawer-overlay ai-backdrop" onMouseDown={onClose} />
      <aside className={`mcp-drawer ai-panel${resizing ? ' is-resizing' : ''}`} data-silk="theme" style={{ width, '--wave': waveMask(3), '--strand': waveMask(choices.length) } as React.CSSProperties} role="dialog" aria-label="AI">
        <div className="ai-edge" onPointerDown={onEdgeDown} onPointerMove={onEdgeMove} onPointerUp={onEdgeUp} onPointerCancel={onEdgeUp} onLostPointerCapture={onEdgeUp} title="Drag to resize" />
        <header className="ai-head">
          <div className="ai-tabs" role="tablist" aria-label="AI">
            {AI_TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-quiet btn-icon" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        {tab === 'assistants' && (
          <div className="ai-body ai-assistants">
            <div className="ai-toolbar">
              <h2 className="ai-title">
                Ask <em className="silk-italic">{assistant.name}</em>
              </h2>
              {isWebPage(activeTab) && (
                <button
                  type="button"
                  className="btn ai-page-btn"
                  disabled={addingPage}
                  title={`Put this page's text in ${assistant.name}'s message box`}
                  onClick={() => void addPage()}
                >
                  <FileText size={14} aria-hidden="true" />
                  Add page
                </button>
              )}
              <button type="button" className="btn btn-quiet btn-icon" title={`Open ${assistant.name} in a tab`} aria-label={`Open ${assistant.name} in a tab`} onClick={() => onNavigate?.(assistant.url)}>
                <ExternalLink size={15} />
              </button>
            </div>
            {/* The assistants, strung on the thread like the new tab's pinned sites. */}
            <div className="ai-strand" role="radiogroup" aria-label="Assistant">
              {choices.map((a) => (
                <button key={a.id} type="button" role="radio" aria-checked={a.id === assistant.id} aria-label={a.name} title={a.name} onClick={() => pickAssistant(a.id)}>
                  <img src={appIcon(new URL(a.url).hostname)} alt="" width={18} height={18} draggable={false} />
                </button>
              ))}
            </div>
            <p className={`ai-page-note${pageNote && !pageNote.ok ? ' error' : ''}`} role="status">
              {pageNote ? (
                <>
                  {pageNote.ok ? <Check size={13} aria-hidden="true" /> : <TriangleAlert size={13} aria-hidden="true" />}
                  {pageNote.text}
                </>
              ) : (
                <>
                  <span>
                    Needs only your {assistant.name} sign-in. Add page puts the page's text and address in the message box; they go to {assistant.company} when you send
                    the message.
                  </span>
                </>
              )}
            </p>
            <div className="ai-frame">
              <NativeAssistantFrame key={assistant.url} url={assistant.url} live={isOpen && !resizing} />
            </div>
          </div>
        )}

        {tab === 'local' && (
          <div className="ai-body ai-local">
            <div className="ai-toolbar">
              <h2 className="ai-title">
                Ask <em className="silk-italic">this PC</em>
              </h2>
            </div>
            <div className="ai-toolbar ai-runtimes">
              <span className={`ai-runtime${ollama ? ' on' : ''}`} title="Ollama, on port 11434">
                <span className="ai-dot" aria-hidden="true" />
                Ollama
              </span>
              <span className={`ai-runtime${lmStudio ? ' on' : ''}`} title="LM Studio, on port 1234">
                <span className="ai-dot" aria-hidden="true" />
                LM Studio
              </span>
              <span className="ai-spacer" />
              {models.length > 0 && (
                <select className="input select ai-model" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
                  {models.map((m) => (
                    <option key={`${m.runtime}:${m.name}`} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" className="btn btn-quiet btn-icon" disabled={scanning || starting} title="Start and look again" aria-label="Start local models and look again" onClick={() => void startAndScan()}>
                <RefreshCw size={14} className={scanning || starting ? 'spin' : ''} />
              </button>
            </div>
            <RuntimeReport starting={starting} result={startResult} onNavigate={onNavigate} />
            {starting && models.length === 0 ? null : scanning && models.length === 0 ? (
              <div className="ai-runtime-report" role="status">
                <p className="ai-runtime-line">
                  <RefreshCw size={13} className="spin" aria-hidden="true" />
                  Looking for models…
                </p>
              </div>
            ) : models.length === 0 ? (
              <div className="ai-empty">
                {ollama || lmStudio ? (
                  <>
                    <h3>{ollama ? 'Ollama' : 'LM Studio'} is running, with no models yet</h3>
                    <p>
                      {ollama ? (
                        <>
                          Get one in a terminal, for example <code className="ai-code">ollama pull llama3.2</code>, then look again.
                        </>
                      ) : (
                        'Download a model in LM Studio and load it, then look again.'
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <h3>No local models running</h3>
                    <p>Install Ollama or LM Studio and Serica starts it whenever you open this tab. Everything stays on this PC.</p>
                  </>
                )}
                <button type="button" className="btn" disabled={scanning || starting} onClick={() => void startAndScan()}>
                  <RefreshCw size={13} className={scanning || starting ? 'spin' : ''} aria-hidden="true" /> Try again
                </button>
              </div>
            ) : (
              <>
                <div className="ai-chat">
                  {messages.length === 0 && (
                    <p className="ai-chat-hint">
                      Ask {model} anything. It runs on this PC, so your messages and any page you include stay here; nothing is sent anywhere.
                    </p>
                  )}
                  {messages.map((m, i) => (
                    <div key={i} className={`ai-msg ${m.role}`}>
                      {m.page && (
                        <span className="ai-msg-page" title={m.page.url}>
                          <FileText size={12} aria-hidden="true" />
                          {m.page.title || m.page.url}
                        </span>
                      )}
                      {m.content || (generating && i === messages.length - 1 ? <span className="ai-typing" aria-label="Writing" /> : null)}
                    </div>
                  ))}
                  <div ref={chatEnd} />
                </div>
                {isWebPage(activeTab) && (
                  <div className="ai-page-row">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={includePage}
                      className={`ai-page-toggle${includePage ? ' on' : ''}`}
                      title={includePage ? 'Stop giving the model this page' : "Give the model this page's text with your message"}
                      onClick={() => {
                        setIncludePage((v) => !v);
                        setPageError('');
                      }}
                    >
                      <FileText size={13} aria-hidden="true" />
                      <span className="ai-page-toggle-label">{includePage ? activeTab!.title || 'This page' : 'Include this page'}</span>
                      {includePage && <X size={12} aria-hidden="true" />}
                    </button>
                    {pageError && (
                      <span className="ai-page-error" role="alert">
                        {pageError}
                      </span>
                    )}
                  </div>
                )}
                <form
                  className="ai-composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (generating) stop();
                    else void send();
                  }}
                >
                  <textarea
                    className="ai-input"
                    value={input}
                    rows={1}
                    placeholder={`Message ${model}`}
                    disabled={generating}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                  />
                  {generating ? (
                    <button type="submit" className="ai-send" aria-label="Stop" title="Stop">
                      <Square size={11} fill="currentColor" strokeWidth={0} />
                    </button>
                  ) : (
                    <button type="submit" className="ai-send" disabled={!input.trim()} aria-label="Send">
                      <ArrowUp size={15} strokeWidth={2.4} />
                    </button>
                  )}
                </form>
              </>
            )}
          </div>
        )}

        {tab === 'tools' && (
          <div className="ai-body ai-tools">
            <h2 className="ai-title">
              Let agents <em className="silk-italic">use Serica</em>
            </h2>
            <McpConnectCard />
            <p className="ai-page-note">
              <span>
                A connected agent can read the text of an open page (the get_page_text tool). That text goes to the agent's app and whoever runs its model. Private tabs
                are never read.
              </span>
            </p>
            <section className="s2-group">
              <h3 className="s2-group-title">Recent calls</h3>
              <div className="ai-log">
                {logs.length === 0 ? (
                  <p className="ai-chat-hint">Nothing yet. Calls from agents show up here as they happen.</p>
                ) : (
                  logs
                    .slice(-60)
                    .reverse()
                    .map((log, i) => (
                      <div key={i} className="ai-log-row">
                        <span className={`ai-dir ${log.direction === 'in' ? 'in' : 'out'}`}>{log.direction === 'in' ? 'in' : 'out'}</span>
                        <span className="ai-mono">{log.method || 'result'}</span>
                        <span className="ai-log-data">{JSON.stringify(log.data)}</span>
                      </div>
                    ))
                )}
              </div>
            </section>
          </div>
        )}
      </aside>
    </>
  );
};

export default McpModal;
