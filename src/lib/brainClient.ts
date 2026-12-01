import { supabase } from "./supabase";

// =============================================================================
// Types
// =============================================================================

export type Pillar = {
  id: "identidade" | "fundamentos" | "personalidade" | "comunicacao" | "situacoes";
  draft: string | null;
  published: string | null;
  publishedAt: string | null;
};

export type Situation = {
  id: string;
  label: string;
  description: string;
  triggers: string[];
  protocol: string;
  priority: "essencial" | "contextual" | "complementar";
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type BrainVersion = {
  id: string;
  tag: string;
  description: string;
  snapshot: Record<string, unknown>;
  authorId: string | null;
  active: boolean;
  createdAt: string;
};

export type AdminConfig = {
  principalModel: string;
  alternativeModel: string;
  validationModel: string;
  embeddingsModel: string;
};

export type BrainEngineRequest = {
  message: string;
  conversationHistory?: { role: string; content: string }[];
  isDraft?: boolean;
  userId?: string;
};

export type BrainBlock = {
  text: string;
  urgent?: boolean;
};

export type BrainEngineResponse = {
  blocks: BrainBlock[];
  model: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  situationsDetected: string[];
  foundationsCount: number;
};

// =============================================================================
// Brain Engine calls
// =============================================================================

export async function callBrainEngine(req: BrainEngineRequest): Promise<BrainEngineResponse> {
  const { data, error } = await supabase.functions.invoke("brain-engine", {
    body: req,
  });
  if (error) throw new Error(error.message ?? "Brain engine call failed");
  return data as BrainEngineResponse;
}

// =============================================================================
// Pillars
// =============================================================================

export async function loadPillars(): Promise<Pillar[]> {
  const { data, error } = await supabase
    .from("brain_pillars")
    .select("id, draft, published, published_at");
  if (error) throw error;
  return (data ?? []).map(r => ({
    id: r.id,
    draft: r.draft ?? null,
    published: r.published ?? null,
    publishedAt: r.published_at ?? null,
  }));
}

export async function savePillarDraft(id: string, draft: string): Promise<void> {
  const { error } = await supabase
    .from("brain_pillars")
    .upsert({ id, draft, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export async function publishPillar(id: string, content: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("brain_pillars")
    .upsert({ id, published: content, published_at: now, updated_at: now });
  if (error) throw error;
}

// =============================================================================
// Situations
// =============================================================================

export async function loadSituations(): Promise<Situation[]> {
  const { data, error } = await supabase
    .from("brain_situations")
    .select("*")
    .order("priority", { ascending: false });
  if (error) throw error;
  return (data ?? []).map(r => ({
    id: r.id,
    label: r.label,
    description: r.description ?? "",
    triggers: r.triggers ?? [],
    protocol: r.protocol,
    priority: r.priority,
    active: r.active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function saveSituation(s: Partial<Situation> & { id: string }): Promise<void> {
  const { error } = await supabase.from("brain_situations").upsert({
    id: s.id,
    label: s.label,
    description: s.description,
    triggers: s.triggers,
    protocol: s.protocol,
    priority: s.priority,
    active: s.active,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function deleteSituation(id: string): Promise<void> {
  const { error } = await supabase.from("brain_situations").delete().eq("id", id);
  if (error) throw error;
}

// =============================================================================
// Foundations (brain_entries + brain_subjects)
// =============================================================================

export async function loadFoundations() {
  const [entriesRes, subjectsRes] = await Promise.all([
    supabase.from("brain_entries").select("*").order("updated_at", { ascending: false }),
    supabase.from("brain_subjects").select("*"),
  ]);
  if (entriesRes.error) throw entriesRes.error;
  if (subjectsRes.error) throw subjectsRes.error;
  return {
    entries: entriesRes.data ?? [],
    subjects: subjectsRes.data ?? [],
  };
}

export async function saveFoundationEntry(entry: Record<string, unknown>): Promise<void> {
  const { error } = await supabase
    .from("brain_entries")
    .upsert({ ...entry, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export async function saveFoundationSubject(subject: Record<string, unknown>): Promise<void> {
  const { error } = await supabase
    .from("brain_subjects")
    .upsert({ ...subject, updated_at: new Date().toISOString() });
  if (error) throw error;
}

// =============================================================================
// Versions
// =============================================================================

export async function loadVersions(): Promise<BrainVersion[]> {
  const { data, error } = await supabase
    .from("brain_versions")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map(r => ({
    id: r.id,
    tag: r.tag,
    description: r.description ?? "",
    snapshot: r.snapshot ?? {},
    authorId: r.author_id,
    active: r.active,
    createdAt: r.created_at,
  }));
}

export async function publishVersion(tag: string, description: string, snapshot: Record<string, unknown>): Promise<BrainVersion> {
  const { data: userData } = await supabase.auth.getUser();

  // Deactivate previous active versions
  await supabase.from("brain_versions").update({ active: false }).eq("active", true);

  const { data, error } = await supabase
    .from("brain_versions")
    .insert({
      tag,
      description,
      snapshot,
      author_id: userData.user?.id ?? null,
      active: true,
    })
    .select()
    .single();
  if (error) throw error;
  return {
    id: data.id,
    tag: data.tag,
    description: data.description ?? "",
    snapshot: data.snapshot ?? {},
    authorId: data.author_id,
    active: data.active,
    createdAt: data.created_at,
  };
}

export async function restoreVersion(versionId: string): Promise<void> {
  const { data: version, error: fetchErr } = await supabase
    .from("brain_versions")
    .select("snapshot")
    .eq("id", versionId)
    .single();
  if (fetchErr) throw fetchErr;

  const snapshot = version.snapshot as Record<string, unknown>;

  // Restore pillars from snapshot
  const pillars = snapshot["pillars"] as Record<string, { draft?: string; published?: string }> ?? {};
  for (const [id, p] of Object.entries(pillars)) {
    await supabase.from("brain_pillars").upsert({
      id,
      draft: p.draft ?? null,
      published: p.published ?? null,
      updated_at: new Date().toISOString(),
    });
  }

  // Set this version as active
  await supabase.from("brain_versions").update({ active: false }).eq("active", true);
  await supabase.from("brain_versions").update({ active: true }).eq("id", versionId);
}

// =============================================================================
// Admin config
// =============================================================================

export async function loadAdminConfig(): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("admin_config").select("key, value");
  if (error) throw error;
  const result: Record<string, string> = {};
  for (const row of data ?? []) result[row.key] = row.value;
  return result;
}

export async function saveAdminConfig(key: string, value: string): Promise<void> {
  const { error } = await supabase
    .from("admin_config")
    .upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw error;
}

// =============================================================================
// Admin role check
// =============================================================================

export async function checkAdminRole(): Promise<boolean> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return false;
  const { data, error } = await supabase
    .from("admin_roles")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (error) return false;
  return data !== null;
}

// =============================================================================
// Conversation history
// =============================================================================

export async function loadConversationHistory(userId: string, limit = 40): Promise<{ role: string; content: string }[]> {
  const { data, error } = await supabase
    .from("conversations")
    .select("role, content, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).reverse().map(r => ({ role: r.role, content: r.content }));
}

// =============================================================================
// localStorage migration (one-time)
// =============================================================================

export async function migrateFromLocalStorage(): Promise<{ migrated: string[]; skipped: string[] }> {
  const migrated: string[] = [];
  const skipped: string[] = [];

  // Migrate pillar drafts
  for (const pillarId of ["identidade", "fundamentos", "personalidade", "comunicacao"]) {
    const draft = localStorage.getItem(`ovelha_pillar_${pillarId}_draft`);
    const published = localStorage.getItem(`ovelha_pillar_${pillarId}_published`);
    const publishedAt = localStorage.getItem(`ovelha_pillar_${pillarId}_publishedAt`);

    if (draft || published) {
      try {
        await supabase.from("brain_pillars").upsert({
          id: pillarId,
          draft: draft ?? null,
          published: published ?? null,
          published_at: publishedAt ?? null,
          updated_at: new Date().toISOString(),
        });
        migrated.push(`pillar:${pillarId}`);
      } catch {
        skipped.push(`pillar:${pillarId}`);
      }
    }
  }

  // Migrate fundamentos entries
  const entriesRaw = localStorage.getItem("ovelha_fundamentos_entries");
  if (entriesRaw) {
    try {
      const entries = JSON.parse(entriesRaw) as Record<string, unknown>[];
      if (entries.length > 0) {
        const rows = entries.map(e => ({ ...e, updated_at: new Date().toISOString() }));
        const { error } = await supabase.from("brain_entries").upsert(rows);
        if (!error) {
          migrated.push(`fundamentos_entries:${entries.length}`);
        } else {
          skipped.push("fundamentos_entries");
        }
      }
    } catch {
      skipped.push("fundamentos_entries");
    }
  }

  // Migrate fundamentos subjects
  const subjectsRaw = localStorage.getItem("ovelha_fundamentos_subjects");
  if (subjectsRaw) {
    try {
      const subjects = JSON.parse(subjectsRaw) as Record<string, unknown>[];
      if (subjects.length > 0) {
        const rows = subjects.map(s => ({ ...s, updated_at: new Date().toISOString() }));
        const { error } = await supabase.from("brain_subjects").upsert(rows);
        if (!error) {
          migrated.push(`fundamentos_subjects:${subjects.length}`);
        } else {
          skipped.push("fundamentos_subjects");
        }
      }
    } catch {
      skipped.push("fundamentos_subjects");
    }
  }

  return { migrated, skipped };
}
