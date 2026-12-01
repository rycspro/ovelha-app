import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { CheckCircle2, XCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { loadAdminConfig, saveAdminConfig } from "@/lib/brainClient";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/admin/ia")({ component: IAPage });

type Provider = {
  id: string;
  name: string;
  logo: string;
  configKey: string;
  models: { key: string; label: string }[];
};

const PROVIDERS: Provider[] = [
  {
    id: "anthropic", name: "Anthropic (Claude)", logo: "🧠", configKey: "anthropic_key",
    models: [
      { key: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
      { key: "claude-opus-4", label: "Claude Opus 4" },
      { key: "claude-haiku-3-5", label: "Claude Haiku 3.5" },
    ],
  },
  {
    id: "openai", name: "OpenAI", logo: "⚡", configKey: "openai_key",
    models: [
      { key: "gpt-4o", label: "GPT-4o" },
      { key: "gpt-4o-mini", label: "GPT-4o Mini" },
    ],
  },
  {
    id: "google", name: "Google Gemini", logo: "✨", configKey: "google_key",
    models: [
      { key: "gemini-1.5-pro", label: "Gemini 1.5 Pro" },
      { key: "gemini-flash", label: "Gemini Flash" },
    ],
  },
];

const MODEL_ROLES = [
  { key: "principal_model",    label: "Modelo principal" },
  { key: "alternative_model",  label: "Modelo alternativo (fallback)" },
  { key: "validation_model",   label: "Modelo de validação" },
  { key: "embeddings_model",   label: "Modelo de embeddings" },
];

function IAPage() {
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [configuredProviders, setConfiguredProviders] = useState<Record<string, boolean>>({});
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [fallback, setFallback] = useState(true);
  const [params, setParams] = useState({ temperature: "0.7", max_tokens: "2048", cost_limit_usd: "50" });
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savingRoles, setSavingRoles] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  // Load config on mount
  useEffect(() => {
    loadAdminConfig()
      .then(cfg => {
        // Keys are stored masked — we just track if they exist
        const configured: Record<string, boolean> = {};
        for (const p of PROVIDERS) {
          configured[p.id] = !!cfg[p.configKey] && cfg[p.configKey] !== "";
        }
        setConfiguredProviders(configured);

        // Load model roles
        const loadedRoles: Record<string, string> = {};
        for (const r of MODEL_ROLES) {
          if (cfg[r.key]) loadedRoles[r.key] = cfg[r.key];
        }
        setRoles(loadedRoles);

        // Load params
        setParams(p => ({
          ...p,
          temperature: cfg["temperature"] ?? p.temperature,
          max_tokens: cfg["max_tokens"] ?? p.max_tokens,
          cost_limit_usd: cfg["cost_limit_usd"] ?? p.cost_limit_usd,
        }));

        setFallback(cfg["auto_fallback"] !== "false");
      })
      .catch(err => setLoadError(`Erro ao carregar configurações: ${err.message}`));
  }, []);

  async function saveKey(provider: Provider) {
    const key = keys[provider.id]?.trim();
    if (!key) {
      alert("Digite a chave de API antes de salvar.");
      return;
    }
    setSavingKey(provider.id);
    try {
      await saveAdminConfig(provider.configKey, key);
      setConfiguredProviders(c => ({ ...c, [provider.id]: true }));
      setKeys(k => ({ ...k, [provider.id]: "" })); // clear from UI after save
      setTestResults(r => ({ ...r, [provider.id]: { ok: true, msg: "Chave salva com sucesso." } }));
    } catch (err) {
      alert(`Erro ao salvar: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingKey(null);
    }
  }

  async function testConnection(provider: Provider) {
    if (!configuredProviders[provider.id] && !keys[provider.id]) {
      alert("Configure e salve a chave de API primeiro.");
      return;
    }
    setTestingId(provider.id);
    setTestResults(r => ({ ...r, [provider.id]: { ok: false, msg: "Testando..." } }));
    try {
      const { data, error } = await supabase.functions.invoke("brain-engine", {
        body: { message: "Olá", isDraft: true },
      });
      if (error) throw error;
      const model = data?.model ?? "desconhecido";
      setTestResults(r => ({ ...r, [provider.id]: { ok: true, msg: `Conectado — modelo: ${model}` } }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResults(r => ({ ...r, [provider.id]: { ok: false, msg: `Erro: ${msg}` } }));
    } finally {
      setTestingId(null);
    }
  }

  async function saveRolesAndParams() {
    setSavingRoles(true);
    try {
      const saves = [
        ...Object.entries(roles).map(([k, v]) => saveAdminConfig(k, v)),
        ...Object.entries(params).map(([k, v]) => saveAdminConfig(k, v)),
        saveAdminConfig("auto_fallback", fallback ? "true" : "false"),
      ];
      await Promise.all(saves);
      alert("Configurações salvas com sucesso.");
    } catch (err) {
      alert(`Erro ao salvar: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingRoles(false);
    }
  }

  return (
    <AdminShell>
      <div className="admin-page">
        <div className="admin-page-header">
          <div>
            <h1 className="admin-page-title">Inteligência Artificial</h1>
            <p className="admin-page-sub">Fornecedores, modelos e configurações de IA</p>
          </div>
        </div>

        {loadError && (
          <div className="admin-alert admin-alert--error" style={{ marginBottom: 20 }}>{loadError}</div>
        )}

        {/* Providers */}
        <h2 className="admin-section-title" style={{ marginBottom: 16 }}>Fornecedores</h2>
        <div className="admin-plan-grid">
          {PROVIDERS.map(p => {
            const isConfigured = configuredProviders[p.id] ?? false;
            const result = testResults[p.id];
            return (
              <div key={p.id} className="admin-plan-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ fontSize: 24 }}>{p.logo}</span>
                    <div>
                      <p style={{ fontWeight: 700 }}>{p.name}</p>
                      <p style={{ fontSize: 12, color: "var(--admin-muted)" }}>{p.id}.com</p>
                    </div>
                  </div>
                  {isConfigured
                    ? <CheckCircle2 size={18} style={{ color: "#16a34a" }} />
                    : <XCircle size={18} style={{ color: "var(--admin-danger)" }} />}
                </div>

                <div className="afield">
                  <label className="afield-label">
                    {isConfigured ? "Nova chave (substitui a salva)" : "Chave de API"}
                  </label>
                  <div className="afield-pass">
                    <input
                      className="afield-input afield-input--pass"
                      type={showKeys[p.id] ? "text" : "password"}
                      placeholder={isConfigured ? "••••••••••••••• (configurada)" : "sk-..."}
                      value={keys[p.id] ?? ""}
                      onChange={e => setKeys(k => ({ ...k, [p.id]: e.target.value }))}
                    />
                    <button type="button" className="afield-eye"
                      onClick={() => setShowKeys(s => ({ ...s, [p.id]: !s[p.id] }))}>
                      {showKeys[p.id] ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>

                {result && (
                  <p style={{ fontSize: 12, marginTop: 6, color: result.ok ? "#16a34a" : "var(--admin-danger)" }}>
                    {result.msg}
                  </p>
                )}

                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button
                    className="admin-btn-sm"
                    onClick={() => testConnection(p)}
                    disabled={testingId === p.id}
                  >
                    {testingId === p.id ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : null}
                    {testingId === p.id ? "Testando..." : "Testar"}
                  </button>
                  <button
                    className="admin-btn-primary"
                    style={{ fontSize: 12, padding: "6px 14px" }}
                    onClick={() => saveKey(p)}
                    disabled={savingKey === p.id || !keys[p.id]}
                  >
                    {savingKey === p.id ? "Salvando..." : "Salvar chave"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Model role assignment */}
        <div className="admin-chart-card" style={{ marginTop: 24 }}>
          <h2 className="admin-section-title">Atribuição de modelos</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            {MODEL_ROLES.map(r => (
              <div key={r.key} className="afield">
                <label className="afield-label">{r.label}</label>
                <select className="afield-select" value={roles[r.key] ?? ""}
                  onChange={e => setRoles(ro => ({ ...ro, [r.key]: e.target.value }))}>
                  <option value="">Não configurado</option>
                  {PROVIDERS.flatMap(p => p.models.map(m => (
                    <option key={m.key} value={m.key}>{p.name} — {m.label}</option>
                  )))}
                </select>
              </div>
            ))}
          </div>
        </div>

        {/* Global params */}
        <div className="admin-chart-card" style={{ marginTop: 20 }}>
          <h2 className="admin-section-title">Parâmetros globais</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 12 }}>
            {[
              { key: "temperature",    label: "Temperatura",           hint: "0.0–2.0" },
              { key: "max_tokens",     label: "Máx. tokens/resposta",  hint: "tokens" },
              { key: "cost_limit_usd", label: "Limite mensal de custo", hint: "USD" },
            ].map(({ key, label, hint }) => (
              <div key={key} className="afield">
                <label className="afield-label">{label} <span style={{ opacity: 0.6 }}>({hint})</span></label>
                <input className="afield-input" type="number"
                  value={(params as Record<string, string>)[key] ?? ""}
                  onChange={e => setParams(c => ({ ...c, [key]: e.target.value }))} />
              </div>
            ))}
          </div>
          <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 10 }}>
            <input type="checkbox" id="fallback" checked={fallback} onChange={e => setFallback(e.target.checked)} />
            <label htmlFor="fallback" style={{ fontSize: 14 }}>
              Ativar fallback automático para modelo alternativo em caso de falha
            </label>
          </div>
          <button
            className="admin-btn-primary"
            style={{ marginTop: 16 }}
            onClick={saveRolesAndParams}
            disabled={savingRoles}
          >
            {savingRoles ? "Salvando..." : "Salvar configurações"}
          </button>
        </div>
      </div>
    </AdminShell>
  );
}
