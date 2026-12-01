import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Download, RotateCcw, Eye, Lock, Loader2 } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { loadVersions, restoreVersion, type BrainVersion } from "@/lib/brainClient";

export const Route = createFileRoute("/admin/versoes")({ component: VersoesPage });

function VersoesPage() {
  const [versions, setVersions] = useState<BrainVersion[]>([]);
  const [selected, setSelected] = useState<BrainVersion | null>(null);
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    loadVersions()
      .then(v => { setVersions(v); setLoading(false); })
      .catch(err => { setError(`Erro ao carregar versões: ${err.message}`); setLoading(false); });
  }, []);

  async function handleRestore(v: BrainVersion) {
    if (!confirm(`Restaurar versão "${v.tag}"? Os pilares publicados serão revertidos para este snapshot.`)) return;
    setRestoring(v.id);
    try {
      await restoreVersion(v.id);
      setVersions(vs => vs.map(x => ({ ...x, active: x.id === v.id })));
      alert(`Versão "${v.tag}" restaurada com sucesso.`);
    } catch (err) {
      alert(`Erro ao restaurar: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRestoring(null);
    }
  }

  function handleExport(v: BrainVersion) {
    const blob = new Blob([JSON.stringify(v.snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ovelha-brain-${v.tag}-${v.createdAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function formatDate(iso: string) {
    return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }

  return (
    <AdminShell>
      <div className="admin-page">
        <div className="admin-page-header">
          <div>
            <h1 className="admin-page-title">Histórico de Versões</h1>
            <p className="admin-page-sub">Versionamento completo e imutável do Cérebro</p>
          </div>
        </div>

        <div className="admin-alert admin-alert--info" style={{ marginBottom: 20, background: "#EBE3D8", borderColor: "#D4C4B0", color: "#6B5744" }}>
          <Lock size={15} /> Cada publicação gera uma versão imutável. Alterações em rascunho não afetam usuários em produção.
        </div>

        {error && <div className="admin-alert admin-alert--error" style={{ marginBottom: 16 }}>{error}</div>}

        {loading ? (
          <div style={{ display: "flex", justifyContent: "center", padding: 40 }}>
            <Loader2 size={24} style={{ animation: "spin 1s linear infinite", color: "var(--admin-muted)" }} />
          </div>
        ) : versions.length === 0 ? (
          <div className="admin-chart-placeholder">
            <p>Nenhuma versão publicada ainda. Use Cérebro → Publicar tudo para criar a primeira versão.</p>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 20 }}>
            <div className="admin-table-wrap" style={{ flex: 1 }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Versão</th><th>Data</th><th>Descrição</th><th>Status</th><th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map(v => (
                    <tr key={v.id} style={{ cursor: "pointer" }} onClick={() => setSelected(v)}>
                      <td style={{ fontWeight: 700, fontFamily: "monospace" }}>{v.tag}</td>
                      <td style={{ fontSize: 13, color: "var(--admin-muted)" }}>{formatDate(v.createdAt)}</td>
                      <td style={{ fontSize: 13, maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {v.description || "—"}
                      </td>
                      <td>
                        {v.active
                          ? <span className="cerebro-tag cerebro-tag--live">Ativa em prod.</span>
                          : <span className="cerebro-tag cerebro-tag--off">Arquivada</span>}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6 }} onClick={e => e.stopPropagation()}>
                          <button className="icon-btn-sm" title="Ver detalhes" onClick={() => setSelected(v)}>
                            <Eye size={14} />
                          </button>
                          {!v.active && (
                            <button
                              className="icon-btn-sm"
                              title="Restaurar versão"
                              disabled={restoring === v.id}
                              onClick={() => handleRestore(v)}
                            >
                              {restoring === v.id
                                ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
                                : <RotateCcw size={14} />}
                            </button>
                          )}
                          <button className="icon-btn-sm" title="Exportar JSON" onClick={() => handleExport(v)}>
                            <Download size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selected && (
              <div className="admin-side-panel">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                  <h3 style={{ fontWeight: 700, fontFamily: "monospace" }}>{selected.tag}</h3>
                  <button className="admin-btn-ghost" style={{ fontSize: 12 }} onClick={() => setSelected(null)}>Fechar</button>
                </div>
                <div className="admin-detail-row"><span>Data</span><strong>{formatDate(selected.createdAt)}</strong></div>
                <div className="admin-detail-row"><span>Status</span><strong>{selected.active ? "Ativa em produção" : "Arquivada"}</strong></div>
                {selected.description && (
                  <div style={{ marginTop: 12 }}>
                    <label className="afield-label">Descrição</label>
                    <p style={{ fontSize: 14, marginTop: 6, lineHeight: 1.6 }}>{selected.description}</p>
                  </div>
                )}
                <div style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 8 }}>
                  <button className="admin-btn-ghost" style={{ fontSize: 13 }} onClick={() => handleExport(selected)}>
                    <Download size={14} /> Exportar JSON
                  </button>
                  {!selected.active && (
                    <button
                      className="admin-btn-ghost"
                      style={{ fontSize: 13 }}
                      disabled={restoring === selected.id}
                      onClick={() => handleRestore(selected)}
                    >
                      {restoring === selected.id
                        ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
                        : <RotateCcw size={14} />}
                      {restoring === selected.id ? "Restaurando..." : "Restaurar esta versão"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
