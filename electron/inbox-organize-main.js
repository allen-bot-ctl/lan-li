'use strict';
// 0.1.96 AI 整理标题 + 0.1.97 寻找重复收纳 + 0.1.98 自动打标签：主进程 IPC。Key 复用帮阅配置。
const path = require('node:path');
const fs = require('node:fs');
const C = require('./reader-core');
const Org = require('./inbox-organize');
const Dedup = require('./inbox-dedup');
const Tag = require('./inbox-tag');
const { complete } = require('./reader-llm');

function createInboxOrganizeController({ ipcMain, promptFile, getStore, keys, llmFetch, usage }) {
  const prompts = C.createPromptStore({ file: promptFile, defaultPrompt: Org.DEFAULT_ORGANIZE_PROMPT });
  const rewrites = new Map();
  const generations = new Map();
  const dedupRuns = new Map();
  const tagRuns = new Map();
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
      const cfg = keys.config();
      // 以磁盘 Key 为准，忽略渲染进程传入的过期 llmReady
      const canLlm = uncertainCount > 0 && !!(cfg && cfg.apiKey);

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


  function tagPayload(id) {
    const loaded = loadEntry(id);
    if (!loaded || !loaded.meta) return null;
    const m = loaded.meta;
    return {
      id: m.id,
      type: m.type,
      title: m.title,
      displayTitle: m.displayTitle,
      body: m.type === 'text' ? Dedup.textBody(m, loaded.full) : '',
      url: Dedup.linkUrl(m),
      sourcePath: m.sourcePath || null,
      file: m.file || '',
      tags: Array.isArray(m.tags) ? m.tags.slice() : []
    };
  }

  function publicTagRow(row) {
    return {
      id: row.id,
      title: row.title || '',
      existing: Array.isArray(row.existing) ? row.existing.slice() : [],
      suggested: Array.isArray(row.suggested) ? row.suggested.slice() : [],
      source: row.source === 'llm' ? 'llm' : 'local'
    };
  }

  async function suggestTags({ rid, ids, llmReady }) {
    const seedIds = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
    const controller = new AbortController();
    if (rid != null) tagRuns.set(rid, controller);
    try {
      let library = [];
      try { library = getStore().tags.list() || []; } catch { library = []; }
      if (!library.length) {
        return { ok: true, emptyLibrary: true, items: [], localCount: 0, uncertainCount: 0, needsLlm: false };
      }

      const items = [];
      for (const id of seedIds) {
        const payload = tagPayload(id);
        if (payload) items.push(payload);
      }
      const found = Tag.suggestItems({ library, items });
      const localRows = found.localRows.map(publicTagRow);
      const pendingLlm = found.pendingLlm;
      const uncertainCount = pendingLlm.length;
      const cfg = keys.config();
      // 以磁盘 Key 为准，忽略渲染进程传入的过期 llmReady
      const canLlm = uncertainCount > 0 && !!(cfg && cfg.apiKey);

      let llmRows = [];
      let llmFailed = false;
      let llmSkipped = false;

      if (uncertainCount > 0 && !canLlm) {
        llmSkipped = true;
      } else if (canLlm) {
        try {
          const raw = await complete({
            system: Tag.buildTagSystem(Tag.DEFAULT_TAG_PROMPT),
            user: Tag.buildTagUser(library, pendingLlm),
            configuration: cfg,
            fetchImpl: llmFetch(),
            timeoutMs: Tag.TAG_TIMEOUT_MS,
            signal: controller.signal,
            reportUsage: usage.record,
            kind: 'inbox-tag'
          });
          if (controller.signal.aborted) return { ok: false, code: 'cancel' };
          const verdicts = Tag.parseTagResponse(raw, pendingLlm.length);
          pendingLlm.forEach((item, i) => {
            const names = verdicts.get(i + 1) || [];
            const suggested = Tag.filterSuggestions(names, library, item.tags || []);
            if (!suggested.length) return;
            llmRows.push(publicTagRow({
              id: item.id,
              title: Tag.itemTitle(item),
              existing: item.tags || [],
              suggested,
              source: 'llm'
            }));
          });
        } catch {
          if (controller.signal.aborted) return { ok: false, code: 'cancel' };
          llmFailed = true;
        }
      }

      return {
        ok: true,
        emptyLibrary: false,
        items: [...localRows, ...llmRows],
        localCount: localRows.length,
        uncertainCount,
        llmSkipped,
        llmFailed,
        needsLlm: uncertainCount > 0 && !canLlm
      };
    } finally {
      if (rid != null) tagRuns.delete(rid);
    }
  }

  function applySuggestedTags({ items }) {
    const store = getStore();
    let added = 0;
    const list = Array.isArray(items) ? items : [];
    for (const row of list) {
      if (!row || typeof row.id !== 'string' || !Array.isArray(row.names)) continue;
      let before = [];
      try {
        const meta = store.list().find((m) => m.id === row.id);
        before = Array.isArray(meta && meta.tags) ? meta.tags.slice() : [];
      } catch { before = []; }
      const beforeKey = new Set(before.map((n) => Tag.tagKey(n)));
      try {
        const meta = store.addExistingTags(row.id, row.names);
        const after = Array.isArray(meta && meta.tags) ? meta.tags : [];
        added += after.filter((n) => !beforeKey.has(Tag.tagKey(n))).length;
      } catch {
        /* 单条失败不影响其余 */
      }
    }
    return { ok: true, added };
  }


  function imageMime(file) {
    const ext = path.extname(file || '').slice(1).toLowerCase();
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    return 'image/png';
  }

  async function ocrImage(id) {
    const store = getStore();
    let entry;
    try { entry = store.get(id); } catch { return { ok: false, code: 'missing' }; }
    const meta = entry && entry.meta;
    if (!meta || meta.type !== 'image') return { ok: false, code: 'unsupported' };
    const saved = typeof meta.ocrText === 'string' ? meta.ocrText : '';
    const cfg = keys.config();
    if (!cfg || !cfg.apiKey) return { ok: false, code: 'no-key', ocrText: saved };
    let data;
    try { data = fs.readFileSync(entry.filePath); } catch { return { ok: false, code: 'failed', ocrText: saved }; }
    const url = `data:${imageMime(entry.filePath)};base64,${data.toString('base64')}`;
    try {
      const text = await complete({
        configuration: cfg,
        fetchImpl: llmFetch(),
        reportUsage: usage && usage.record,
        kind: 'ocr',
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: '识别这张图片里的全部文字，按原来的阅读顺序输出。只输出识别到的文字，不要解释，不要加标题。' },
            { type: 'image_url', image_url: { url } }
          ]
        }]
      });
      const ocrText = String(text || '').trim();
      store.saveOcrText(id, ocrText);
      return { ok: true, ocrText };
    } catch {
      return { ok: false, code: 'failed', ocrText: saved };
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
    ipcMain.handle('inbox:suggestTags', (_e, a) => suggestTags(a || {}));
    ipcMain.on('inbox:cancelSuggestTags', (_e, rid) => { const c = tagRuns.get(rid); if (c) c.abort(); });
    ipcMain.handle('inbox:applySuggestedTags', (_e, a) => applySuggestedTags(a || {}));
    ipcMain.handle('inbox:ocrImage', (_e, id) => ocrImage(id));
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
