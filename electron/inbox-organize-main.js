'use strict';
// 0.1.96 AI 整理标题 + 0.1.97 寻找重复收纳：主进程 IPC。Key 复用帮阅配置。
const path = require('node:path');
const fs = require('node:fs');
const C = require('./reader-core');
const Org = require('./inbox-organize');
const Dedup = require('./inbox-dedup');
const { complete } = require('./reader-llm');

function createInboxOrganizeController({ ipcMain, promptFile, getStore, keys, llmFetch, usage }) {
  const prompts = C.createPromptStore({ file: promptFile, defaultPrompt: Org.DEFAULT_ORGANIZE_PROMPT });
  const rewrites = new Map();
  const generations = new Map();
  const dedupRuns = new Map();
  let e2eRewriteAborts = 0;

  function loadEntry(id) {
    const store = getStore();
    let meta = null;
    try {
      meta = store.list().find((m) => m.id === id) || null;
    } catch { meta = null; }
    if (!meta) {
      try { meta = store.get(id).meta; } catch { return null; }
    }
    let full = null;
    if (meta.type === 'text' && !(typeof meta.body === 'string' && meta.body)) {
      try { full = store.get(id); } catch { /* 只用 preview */ }
    }
    return { meta, full };
  }

  function fingerprint(meta) {
    if (!meta || meta.archived === true || meta.isDir) return null;
    const type = meta.type;
    if (!['text', 'image', 'file', 'link'].includes(type)) return null;
    const base = {
      id: meta.id,
      type,
      createdAt: meta.createdAt,
      createdMs: meta.createdMs,
      label: Dedup.itemLabel(meta),
      isDir: !!meta.isDir,
      archived: meta.archived === true
    };
    if (type === 'text') {
      const loaded = loadEntry(meta.id);
      base.body = Dedup.textBody(loaded?.meta || meta, loaded?.full);
      return base;
    }
    if (type === 'link') {
      base.url = Dedup.linkUrl(meta);
      return base;
    }
    // image / file：算 sha256；缺失时用 sourcePath+size
    let filePath = null;
    let missing = false;
    try {
      const got = getStore().get(meta.id);
      filePath = got.filePath || (got.dir && meta.file ? path.join(got.dir, meta.file) : null);
      if (type === 'file') missing = !!got.meta.missing;
      else if (filePath) missing = !fs.existsSync(filePath);
      else missing = true;
    } catch {
      missing = true;
    }
    base.missing = missing;
    base.sourcePath = meta.sourcePath || null;
    base.size = Number(meta.size) || 0;
    if (!missing && filePath) {
      const real = (() => {
        try { return fs.realpathSync(filePath); } catch { return filePath; }
      })();
      base.sha256 = Dedup.fileSha256(real);
      if (!base.sha256) {
        base.missing = true;
        base.sha256 = null;
      }
    } else {
      base.sha256 = null;
      base.missing = true;
    }
    return base;
  }

  function publicGroup(g, extra = {}) {
    return {
      type: g.type,
      source: g.source,
      keepId: g.keepId,
      failed: !!extra.failed,
      items: (g.items || []).map((it) => ({
        id: it.id,
        type: it.type,
        label: it.label || Dedup.itemLabel(it),
        createdAt: it.createdAt,
        createdMs: it.createdMs,
        body: it.body,
        url: it.url
      })),
      ...extra
    };
  }

  async function rewritePrompt({ rid, prompt, request }) {
    const cfg = keys.config();
    if (!cfg.apiKey) return { ok: false, code: 'no-key', error: C.NO_KEY };
    const req = String(request == null ? '' : request).trim().slice(0, C.MAX_REQUEST_CHARS);
    const base = String(prompt == null ? '' : prompt).trim() || Org.DEFAULT_ORGANIZE_PROMPT;
    if (!req) return { ok: false, code: 'no-request', error: '先写一下想怎么改' };
    const controller = new AbortController();
    if (rid != null) rewrites.set(rid, controller);
    const aborted = () => { e2eRewriteAborts += 1; return { ok: false, code: 'cancel' }; };
    try {
      const msgs = Org.buildOrganizeRewriteMessages({ prompt: base, request: req });
      const raw = await complete({
        system: msgs.system,
        user: msgs.user,
        configuration: cfg,
        fetchImpl: llmFetch(),
        signal: controller.signal,
        reportUsage: usage.record,
        kind: 'inbox-prompt-rewrite'
      });
      if (controller.signal.aborted) return aborted();
      const out = C.cleanRewrite(raw);
      if (!out) return { ok: false, code: 'empty', error: C.rewriteErrorText({ code: 'empty' }) };
      if ([...out].length > C.MAX_PROMPT_CHARS) return { ok: false, code: 'too-long', error: C.REWRITE_TOO_LONG };
      return { ok: true, prompt: out };
    } catch (e) {
      if (controller.signal.aborted) return aborted();
      return { ok: false, code: (e && e.code) || 'network', error: C.rewriteErrorText(e) };
    } finally {
      if (rid != null) rewrites.delete(rid);
    }
  }

  async function generateOne(entry, signal) {
    const current = Org.itemTitle(entry.meta);
    const cfg = keys.config();
    try {
      const raw = await complete({
        system: Org.buildOrganizeSystem(prompts.get()),
        user: Org.buildOrganizeUser(entry.meta, entry.full),
        configuration: cfg,
        fetchImpl: llmFetch(),
        timeoutMs: Org.TITLE_TIMEOUT_MS,
        signal,
        reportUsage: usage.record,
        kind: 'inbox-title'
      });
      if (signal.aborted) return { id: entry.meta.id, ok: false, failed: true, current };
      const norm = Org.normalizeGeneratedTitle(raw);
      if (!norm.ok) return { id: entry.meta.id, ok: false, failed: true, current };
      return {
        id: entry.meta.id,
        ok: true,
        failed: false,
        current,
        title: norm.title,
        unchanged: norm.title === current
      };
    } catch {
      if (signal.aborted) return { id: entry.meta.id, ok: false, failed: true, current, canceled: true };
      return { id: entry.meta.id, ok: false, failed: true, current };
    }
  }

  async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const i = next;
        next += 1;
        out[i] = await fn(items[i], i);
      }
    }
    const n = Math.min(Math.max(1, limit), Math.max(items.length, 1));
    await Promise.all(Array.from({ length: items.length ? n : 0 }, worker));
    return out;
  }

  async function organizeTitles({ rid, ids }) {
    const cfg = keys.config();
    if (!cfg.apiKey) return { ok: false, code: 'no-key', error: C.NO_KEY };
    const list = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
    const controller = new AbortController();
    if (rid != null) generations.set(rid, controller);
    try {
      const slots = list.map((id) => {
        const loaded = loadEntry(id);
        return loaded && loaded.meta ? { id, loaded } : { id, loaded: null };
      });
      const runnable = slots.filter((s) => s.loaded);
      const generated = await mapLimit(runnable, Org.TITLE_CONCURRENCY, (entry) => generateOne(entry.loaded, controller.signal));
      if (controller.signal.aborted) return { ok: false, code: 'cancel', items: [] };
      const byId = new Map(generated.map((item) => [item.id, item]));
      return {
        ok: true,
        items: slots.map((s) => byId.get(s.id) || { id: s.id, ok: false, failed: true, current: '' })
      };
    } finally {
      if (rid != null) generations.delete(rid);
    }
  }

  async function findDuplicates({ rid, ids, llmReady }) {
    const seedIds = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
    const controller = new AbortController();
    if (rid != null) dedupRuns.set(rid, controller);
    try {
      let metas = [];
      try { metas = getStore().list() || []; } catch { metas = []; }
      const items = [];
      for (const meta of metas) {
        const fp = fingerprint(meta);
        if (fp) items.push(fp);
      }
      const found = Dedup.findDuplicateGroups({ seedIds, items });
      const localGroups = found.localGroups.map((g) => publicGroup(g));
      const pendingLlm = found.llmGroups;
      const uncertainCount = pendingLlm.length;
      const wantLlm = !!llmReady && uncertainCount > 0;
      const cfg = keys.config();
      const canLlm = wantLlm && !!(cfg && cfg.apiKey);

      let llmGroups = [];
      let llmFailed = false;
      let llmSkipped = false;

      if (uncertainCount > 0 && !canLlm) {
        llmSkipped = true;
      } else if (canLlm) {
        try {
          const raw = await complete({
            system: Dedup.buildDedupSystem(Dedup.DEFAULT_DEDUP_PROMPT),
            user: Dedup.buildDedupUser(pendingLlm),
            configuration: cfg,
            fetchImpl: llmFetch(),
            timeoutMs: Dedup.DEDUP_TIMEOUT_MS,
            signal: controller.signal,
            reportUsage: usage.record,
            kind: 'inbox-dedup'
          });
          if (controller.signal.aborted) return { ok: false, code: 'cancel' };
          const verdicts = Dedup.parseDedupResponse(raw, pendingLlm.length);
          pendingLlm.forEach((g, i) => {
            const n = i + 1;
            if (!verdicts.has(n)) {
              llmGroups.push(publicGroup(g, { failed: true, source: 'llm' }));
              return;
            }
            if (verdicts.get(n)) llmGroups.push(publicGroup(g, { source: 'llm' }));
          });
        } catch {
          if (controller.signal.aborted) return { ok: false, code: 'cancel' };
          llmFailed = true;
          llmGroups = pendingLlm.map((g) => publicGroup(g, { failed: true, source: 'llm' }));
        }
      }

      const groups = Dedup.sortGroups([...localGroups, ...llmGroups]);
      return {
        ok: true,
        groups,
        localCount: localGroups.length,
        uncertainCount,
        llmSkipped,
        llmFailed,
        needsLlm: uncertainCount > 0 && !canLlm
      };
    } finally {
      if (rid != null) dedupRuns.delete(rid);
    }
  }

  function register() {
    ipcMain.handle('inbox:getOrganizePrompt', () => ({
      prompt: prompts.get(),
      defaultPrompt: Org.DEFAULT_ORGANIZE_PROMPT,
      max: C.MAX_PROMPT_CHARS
    }));
    ipcMain.handle('inbox:saveOrganizePrompt', (_e, t) => prompts.save(t));
    ipcMain.handle('inbox:resetOrganizePrompt', () => { const p = prompts.reset(); return { ok: true, prompt: p }; });
    ipcMain.handle('inbox:rewriteOrganizePrompt', (_e, a) => rewritePrompt(a || {}));
    ipcMain.on('inbox:cancelRewriteOrganize', (_e, rid) => { const c = rewrites.get(rid); if (c) c.abort(); });
    ipcMain.handle('inbox:organizeTitles', (_e, a) => organizeTitles(a || {}));
    ipcMain.on('inbox:cancelOrganizeTitles', (_e, rid) => { const c = generations.get(rid); if (c) c.abort(); });
    ipcMain.handle('inbox:findDuplicates', (_e, a) => findDuplicates(a || {}));
    ipcMain.on('inbox:cancelFindDuplicates', (_e, rid) => { const c = dedupRuns.get(rid); if (c) c.abort(); });
  }

  return {
    prompts,
    register,
    e2e: {
      rewriteStats: () => ({ aborts: e2eRewriteAborts, inFlight: rewrites.size }),
      promptFile
    }
  };
}

module.exports = { createInboxOrganizeController };
