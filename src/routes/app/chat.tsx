import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useRef, useEffect } from "react";
import { Send, Shield } from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import { supabase } from "@/lib/supabase";
import { callBrainEngine } from "@/lib/brainClient";
import { SAFETY_NUMBERS } from "@/lib/brainEngine";

export const Route = createFileRoute("/app/chat")({ component: ChatScreen });

type Msg = {
  role: "user" | "ai";
  text: string;
  urgent?: boolean;
  seqId?: string;
};

const DELAYS = { normal: 1200, urgent: 0, min: 300 };

function ChatScreen() {
  const navigate = useNavigate();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [history, setHistory] = useState<{ role: string; content: string }[]>([]);
  const [initError, setInitError] = useState<string | null>(null);
  const seqRef = useRef<string | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auth check and load history
  useEffect(() => {
    supabase.auth.getUser().then(async ({ data, error }) => {
      if (error || !data.user) {
        navigate({ to: "/auth/login" });
        return;
      }
      setUserId(data.user.id);

      // Load recent conversation history from Supabase
      try {
        const { data: rows } = await supabase
          .from("conversations")
          .select("role, content, created_at")
          .eq("user_id", data.user.id)
          .order("created_at", { ascending: false })
          .limit(40);

        const historyRows = (rows ?? []).reverse();
        setHistory(historyRows.map(r => ({ role: r.role, content: r.content })));

        // Populate chat display from history
        const displayMsgs: Msg[] = historyRows.map(r => ({
          role: r.role === "assistant" ? "ai" : "user",
          text: r.content,
        }));
        setMsgs(displayMsgs);
      } catch {
        // If history fails, still allow chatting
        setInitError(null);
      }
    });
  }, [navigate]);

  // Auto-scroll
  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, isTyping]);

  async function send() {
    if (!input.trim() || isTyping || !userId) return;

    const seqId = crypto.randomUUID();
    seqRef.current = seqId;

    const userText = input.trim();
    setInput("");
    setMsgs(m => [...m, { role: "user", text: userText }]);
    setIsTyping(true);

    // Auto-resize textarea
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    let response;
    try {
      response = await callBrainEngine({
        message: userText,
        conversationHistory: history.slice(-20),
        isDraft: false,
        userId,
      });
    } catch (err) {
      if (seqRef.current !== seqId) return;
      setIsTyping(false);
      const errMsg = err instanceof Error ? err.message : "Erro desconhecido";
      const isKeyMissing = errMsg.includes("API key not configured");
      setMsgs(m => [...m, {
        role: "ai",
        text: isKeyMissing
          ? "O Ovelha ainda não está conectado a um modelo de IA. Configure a chave de API em Admin > IA."
          : "Não consegui me conectar agora. Tente novamente em instantes.",
      }]);
      return;
    }

    const { blocks } = response;

    // Update history for next call
    setHistory(h => [
      ...h,
      { role: "user", content: userText },
      { role: "assistant", content: blocks.map(b => b.text).join("\n\n") },
    ]);

    for (let i = 0; i < blocks.length; i++) {
      if (seqRef.current !== seqId) return;

      const block = blocks[i];

      if (!block.urgent && i > 0) {
        await new Promise(r => setTimeout(r, DELAYS.normal));
        if (seqRef.current !== seqId) return;
      }

      setIsTyping(false);

      setMsgs(m => [...m, {
        role: "ai",
        text: block.text,
        urgent: block.urgent,
        seqId,
      }]);

      if (i < blocks.length - 1) {
        await new Promise(r => setTimeout(r, DELAYS.min));
        if (seqRef.current !== seqId) return;
        setIsTyping(true);
      }
    }

    setIsTyping(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  function handleInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    // Auto-resize
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  }

  return (
    <AppShell>
      <div className="chat-page">
        {/* Header */}
        <div className="chat-header">
          <div className="chat-header-info">
            <span className="chat-avatar">🐑</span>
            <div>
              <span className="chat-name">Ovelha</span>
              <span className="chat-status">
                {isTyping ? "digitando..." : "online"}
              </span>
            </div>
          </div>
        </div>

        {/* Error banner */}
        {initError && (
          <div className="chat-banner chat-banner--error">{initError}</div>
        )}

        {/* Messages */}
        <div ref={chatRef} className="chat-messages">
          {msgs.length === 0 && !isTyping && (
            <div className="chat-empty">
              <span className="chat-empty-emoji">🐑</span>
              <p className="chat-empty-text">Olá! Estou aqui para ouvir.<br />Como você está hoje?</p>
              <div className="chat-safety-note">
                <Shield size={12} />
                <span>Em crise? <strong>CVV: {SAFETY_NUMBERS.CVV}</strong> · SAMU: {SAFETY_NUMBERS.SAMU}</span>
              </div>
            </div>
          )}

          {msgs.map((m, i) => (
            <div
              key={i}
              className={`chat-bubble-wrap chat-bubble-wrap--${m.role}${m.urgent ? " chat-bubble-wrap--urgent" : ""}`}
            >
              <div className={`chat-bubble chat-bubble--${m.role}${m.urgent ? " chat-bubble--urgent" : ""}`}>
                {m.urgent && (
                  <div className="chat-urgent-badge">
                    <Shield size={12} /> Mensagem urgente
                  </div>
                )}
                <p className="chat-bubble-text">{m.text}</p>
              </div>
            </div>
          ))}

          {isTyping && (
            <div className="chat-bubble-wrap chat-bubble-wrap--ai">
              <div className="chat-bubble chat-bubble--ai chat-bubble--typing">
                <span /><span /><span />
              </div>
            </div>
          )}
        </div>

        {/* Input */}
        <div className="chat-input-row">
          <textarea
            ref={textareaRef}
            className="chat-input"
            rows={1}
            placeholder={
              !userId
                ? "Carregando..."
                : isTyping
                ? "Aguarde a resposta..."
                : "Escreva uma mensagem..."
            }
            value={input}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            disabled={!userId || isTyping}
          />
          <button
            className="chat-send-btn"
            onClick={send}
            disabled={!input.trim() || !userId || isTyping}
            aria-label="Enviar mensagem"
          >
            <Send size={18} />
          </button>
        </div>

        <div className="nav-spacer" />
      </div>
    </AppShell>
  );
}
