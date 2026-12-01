import { createFileRoute } from "@tanstack/react-router";
import { useState, useRef, useEffect } from "react";
import {
  FlaskConical, Send, ThumbsUp, ThumbsDown, Edit2, Save,
  Zap, Clock, ChevronDown, ChevronUp,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { callBrainEngine } from "@/lib/brainClient";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/admin/laboratorio")({ component: LaboratorioPage });

type Msg = {
  role: "user" | "ai";
  text: string;
  tokens?: number;
  latency?: number;
  cacheRead?: number;
  cacheWrite?: number;
  rating?: "ok" | "bad" | null;
  urgent?: boolean;
  seqId?: string;
};

const DELAYS = [
  { label: "Rápido (0.5s)", ms: 500 },
  { label: "Natural (1.2s)", ms: 1200 },
  { label: "Pausado (2s)", ms: 2000 },
];

type BrainStatus = {
  pillar: string;
  label: string;
  icon: string;
  status: "publicado" | "rascunho" | "vazio";
};

const PILLAR_META: Record<string, { label: string; icon: string }> = {
  identidade:    { label: "Identidade",    icon: "🌱" },
  fundamentos:   { label: "Fundamentos",   icon: "📖" },
  personalidade: { label: "Personalidade", icon: "🧠" },
  comunicacao:   { label: "Comunicação",   icon: "💬" },
  situacoes:     { label: "Situações",     icon: "🛡️" },
};

function LaboratorioPage() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [correction, setCorrection] = useState<{ idx: number; text: string } | null>(null);
  const [showBrain, setShowBrain] = useState(true);
  const [blockDelay, setBlockDelay] = useState(DELAYS[1].ms);
  const [brainStatus, setBrainStatus] = useState<BrainStatus[]>([]);
  const [history, setHistory] = useState<{ role: string; content: string }[]>([]);
  const [callError, setCallError] = useState<string | null>(null);
  const seqRef = useRef<string | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);

  // Load brain pillar status from Supabase
  useEffect(() => {
    const load = async () => {
      try {
        const { data } = await supabase
          .from("brain_pillars")
          .select("id, draft, published");
        const rows = data ?? [];
        const statuses: BrainStatus[] = Object.entries(PILLAR_META).map(([id, meta]) => {
          const row = rows.find(r => r.id === id);
          const status: BrainStatus["status"] = row?.published
            ? "publicado"
            : row?.draft
            ? "rascunho"
            : "vazio";
          return { pillar: id, label: meta.label, icon: meta.icon, status };
        });
        setBrainStatus(statuses);
      } catch {
        setBrainStatus(Object.entries(PILLAR_META).map(([id, meta]) => ({
          pillar: id, label: meta.label, icon: meta.icon, status: "vazio" as const,
        })));
      }
    };
    load();
  }, []);

  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, isTyping]);

  const totalIn = msgs.filter(m => m.role === "ai").reduce((s, m) => s + (m.tokens ?? 0), 0);
  const totalCacheRead = msgs.filter(m => m.role === "ai").reduce((s, m) => s + (m.cacheRead ?? 0), 0);
  const aiMsgsWithLatency = msgs.filter(m => m.role === "ai" && m.latency);
  const avgLatency = aiMsgsWithLatency.length > 0
    ? Math.round(aiMsgsWithLatency.reduce((s, m) => s + (m.latency ?? 0), 0) / aiMsgsWithLatency.length)
    : 0;

  async function send() {
    if (!input.trim() || isTyping) return;

    const seqId = crypto.randomUUID();
    seqRef.current = seqId;

    const userText = input.trim();
    setInput("");
    setCallError(null);
    setMsgs(m => [...m, { role: "user", text: userText }]);
    setIsTyping(true);

    const startMs = Date.now();

    let response;
    try {
      response = await callBrainEngine({
        message: userText,
        conversationHistory: history.slice(-20),
        isDraft: true,
      });
    } catch (err) {
      if (seqRef.current !== seqId) return;
      setIsTyping(false);
      const errMsg = err instanceof Error ? err.message : String(err);
      setCallError(`Erro ao chamar o Brain Engine: ${errMsg}`);
      return;
    }

    const latencyMs = Date.now() - startMs;
    const { blocks, usage } = response;

    // Update history
    setHistory(h => [
      ...h,
      { role: "user", content: userText },
      { role: "assistant", content: blocks.map(b => b.text).join("\n\n") },
    ]);

    for (let i = 0; i < blocks.length; i++) {
      if (seqRef.current !== seqId) return;
      const block = blocks[i];

      if (!block.urgent && i > 0) {
        await new Promise(r => setTimeout(r, blockDelay));
        if (seqRef.current !== seqId) return;
      }

      setIsTyping(false);

      const isFirst = i === 0;
      const msg: Msg = {
        role: "ai",
        text: block.text,
        urgent: block.urgent,
        tokens: isFirst ? (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0) : undefined,
        latency: isFirst ? latencyMs : undefined,
        cacheRead: isFirst ? (usage?.cacheReadTokens ?? 0) : undefined,
        cacheWrite: isFirst ? (usage?.cacheWriteTokens ?? 0) : undefined,
        rating: null,
        seqId,
      };

      setMsgs(m => [...m, msg]);

      if (i < blocks.length - 1) {
        await new Promise(r => setTimeout(r, 120));
        if (seqRef.current !== seqId) return;
        setIsTyping(true);
      }
    }

    setIsTyping(false);
  }

  function rate(idx: number, r: "ok" | "bad") {
    setMsgs(m => m.map((x, i) => i === idx ? { ...x, rating: r } : x));
  }

  function saveCorrection() {
    if (!correction) return;
    setMsgs(m => m.map((x, i) => i === correction.idx ? { ...x, text: correction.text } : x));
    setCorrection(null);
    alert("Correção salva. Revise em Cérebro > Fundamentos antes de publicar.");
  }

  return (
    <AdminShell>
      <div className="admin-page" style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 60px)", overflow: "hidden" }}>
        <div className="admin-page-header" style={{ flexShrink: 0 }}>
          <div>
            <h1 className="admin-page-title">Laboratório de Personalidade</h1>
            <p className="admin-page-sub">Teste o Cérebro sem afetar usuários reais</p>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <div className="admin-select-wrap">
              <label style={{ fontSize: 12, color: "var(--admin-muted)" }}>Intervalo</label>
              <select className="afield-select" value={blockDelay} onChange={e => setBlockDelay(Number(e.target.value))}>
                {DELAYS.map(d => <option key={d.ms} value={d.ms}>{d.label}</option>)}
              </select>
            </div>
          </div>
        </div>

        {/* Brain Engine context panel */}
        <div style={{ flexShrink: 0, borderBottom: "1px solid var(--admin-border)", background: "#FDFAF7" }}>
          <button
            onClick={() => setShowBrain(s => !s)}
            style={{ width: "100%", padding: "10px 20px", display: "flex", alignItems: "center", gap: 8,
              background: "none", border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "var(--admin-text)" }}>
            <Zap size={14} style={{ color: "#F59E0B" }} />
            Brain Engine
            <span style={{ marginLeft: 4, fontWeight: 400, color: "var(--admin-muted)", fontSize: 12 }}>
              {brainStatus.filter(b => b.status === "publicado").length}/{brainStatus.length} pilares compilados
            </span>
            {totalIn > 0 && (
              <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--admin-muted)", display: "flex", gap: 12 }}>
                <span><Zap size={11} style={{ display: "inline", verticalAlign: "middle" }} /> {totalIn.toLocaleString()} tokens</span>
                {totalCacheRead > 0 && <span style={{ color: "#16a34a" }}>⚡ {totalCacheRead.toLocaleString()} cache</span>}
                {avgLatency > 0 && <span><Clock size={11} style={{ display: "inline", verticalAlign: "middle" }} /> {avgLatency}ms</span>}
              </span>
            )}
            <span style={{ marginLeft: totalIn > 0 ? 8 : "auto" }}>{showBrain ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
          </button>
          {showBrain && (
            <div style={{ padding: "0 20px 14px", display: "flex", gap: 12, flexWrap: "wrap" }}>
              {brainStatus.map(b => (
                <div key={b.pillar} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12,
                  padding: "5px 12px", borderRadius: 999, border: "1px solid var(--admin-border)",
                  background: b.status === "publicado" ? "#F0FDF4" : b.status === "rascunho" ? "#FEF9EC" : "#F7F3EF",
                  color: b.status === "publicado" ? "#15803d" : b.status === "rascunho" ? "#A07820" : "var(--admin-muted)" }}>
                  <span>{b.icon}</span>
                  <span style={{ fontWeight: 600 }}>{b.label}</span>
                  <span style={{ opacity: 0.7 }}>
                    {b.status === "publicado" ? "✓ compilado" : b.status === "rascunho" ? "rascunho" : "vazio"}
                  </span>
                </div>
              ))}
              <div style={{ fontSize: 11, color: "var(--admin-muted)", alignSelf: "center", marginLeft: 4 }}>
                Respostas reais via Edge Function. Modo rascunho — sem impacto em produção.
              </div>
            </div>
          )}
        </div>

        {/* Error banner */}
        {callError && (
          <div className="admin-alert admin-alert--error" style={{ flexShrink: 0, margin: "8px 20px 0" }}>
            {callError}
          </div>
        )}

        {/* Chat */}
        <div ref={chatRef} className="lab-chat">
          {msgs.length === 0 && !isTyping && (
            <div className="admin-chart-placeholder" style={{ flex: 1 }}>
              <FlaskConical size={32} style={{ color: "var(--admin-muted)" }} />
              <p>Envie uma mensagem para testar o Cérebro com respostas reais</p>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`lab-msg lab-msg--${m.role}`}>
              <div className={`lab-bubble${m.urgent ? " lab-bubble--urgent" : ""}`}>
                {correction?.idx === i ? (
                  <div>
                    <textarea className="afield-textarea" rows={4}
                      value={correction.text}
                      onChange={e => setCorrection(c => c ? { ...c, text: e.target.value } : c)}
                    />
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      <button className="admin-btn-ghost" style={{ fontSize: 12 }} onClick={() => setCorrection(null)}>Cancelar</button>
                      <button className="admin-btn-primary" style={{ fontSize: 12 }} onClick={saveCorrection}><Save size={12} /> Salvar correção</button>
                    </div>
                  </div>
                ) : (
                  <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
                )}
              </div>
              {m.role === "ai" && (
                <div className="lab-msg-meta">
                  {m.tokens != null && <span><Zap size={11} /> {m.tokens} tokens</span>}
                  {m.cacheRead != null && m.cacheRead > 0 && <span style={{ color: "#16a34a" }}>⚡ {m.cacheRead} cache</span>}
                  {m.latency != null && <span><Clock size={11} /> {m.latency}ms</span>}
                  <button className={`lab-rate${m.rating === "ok" ? " lab-rate--ok" : ""}`} onClick={() => rate(i, "ok")}><ThumbsUp size={13} /></button>
                  <button className={`lab-rate${m.rating === "bad" ? " lab-rate--bad" : ""}`} onClick={() => rate(i, "bad")}><ThumbsDown size={13} /></button>
                  <button className="icon-btn-sm" title="Corrigir resposta" onClick={() => setCorrection({ idx: i, text: m.text })}><Edit2 size={13} /></button>
                </div>
              )}
            </div>
          ))}
          {isTyping && (
            <div className="lab-msg lab-msg--ai">
              <div className="lab-bubble lab-bubble--loading">
                <span /><span /><span />
              </div>
            </div>
          )}
        </div>

        {/* Input */}
        <div className="lab-input-row">
          <textarea
            className="lab-input"
            rows={2}
            placeholder={isTyping ? "Enviando nova mensagem cancela a sequência em andamento..." : "Digite uma mensagem de teste..."}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          <button className="admin-btn-primary lab-send" onClick={send} disabled={!input.trim()}>
            <Send size={18} />
          </button>
        </div>
      </div>
    </AdminShell>
  );
}
