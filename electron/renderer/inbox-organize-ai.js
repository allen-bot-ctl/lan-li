'use strict';
// 0.1.96 整理页「AI 整理」与设置 › 收纳「整理标题」；0.1.97 自动寻找重复收纳；0.1.98 自动打标签。
(function () {
  const $ = (id) => document.getElementById(id);
  const menu = $('inbox-ai-menu');
  const nollm = $('inbox-ai-nollm');
  const preview = $('inbox-ai-preview');
  const dedupPreview = $('inbox-ai-dedup-preview');
  const loading = $('inbox-ai-loading');
  const listEl = $('inbox-ai-preview-list');
  const summaryEl = $('inbox-ai-preview-summary');
  const acceptBtn = $('inbox-ai-preview-accept');
  const dedupListEl = $('inbox-ai-dedup-list');
  const dedupSummaryEl = $('inbox-ai-dedup-summary');
  const dedupAcceptBtn = $('inbox-ai-dedup-accept');
  const dedupBanner = $('inbox-ai-dedup-banner');
  const dedupBannerText = $('inbox-ai-dedup-banner-text');
  const promptEl = $('inbox-organize-prompt');
  const promptErr = $('inbox-organize-prompt-err');
  const aiBtn = $('inbox-ai-btn');
  const titlesBtn = $('inbox-ai-titles');
  const dedupBtn = $('inbox-ai-dedup');
  const tagsBtn = $('inbox-ai-tags');
  const nollmTitle = $('inbox-ai-nollm-title');
  const nollmDesc = $('inbox-ai-nollm-desc');
  const tagPreview = $('inbox-ai-tag-preview');
  const tagListEl = $('inbox-ai-tag-list');
  const tagSummaryEl = $('inbox-ai-tag-summary');
  const tagAcceptBtn = $('inbox-ai-tag-accept');
  const tagBanner = $('inbox-ai-tag-banner');
  const tagBannerText = $('inbox-ai-tag-banner-text');

  const NOLLM_TITLE = '整理标题会用到设置里的大模型，配置好再试。';
  const NOLLM_DEDUP = '有些条目本地比不准，会用到设置里的大模型，配置好再试。';
  const NOLLM_TAG = '有些条目本地拿不准，会用到设置里的大模型，配置好再试。';
  const NOLLM_EMPTY_TAGS = '自动打标签只用你已有的标签，不会新建。先在设置 › 收纳里添加，再试。';
  const NOLLM_HEAD_LLM = '还没配置大模型';
  const NOLLM_HEAD_TAGS = '还没有标签';
  const TYPE_LABEL = { text: '文字', image: '图片', file: '文件', link: '链接' };

  let promptDirty = false;
  let previewRows = [];
  let dedupGroups = [];
  let genRid = 0;
  let genBusy = false;
  let dedupBusy = false;
  let acceptBusy = false;
  let dedupAcceptBusy = false;
  let loadingMode = 'titles';
  let tagBusy = false;
  let tagAcceptBusy = false;
  let tagRows = [];
  let tagUncertain = 0;

  function promptMsg(text) {
    promptErr.textContent = text || '';
    promptErr.hidden = !text;
  }

  function llmReady() {
    return typeof window.isLlmReady === 'function' ? window.isLlmReady() : false;
  }

  async function ensureLlmReady() {
    if (llmReady()) return true;
    if (typeof window.syncLlmHint === 'function') await window.syncLlmHint();
    return llmReady();
  }

  function hideOverlays() {
    menu.hidden = true;
    nollm.hidden = true;
    preview.hidden = true;
    if (dedupPreview) dedupPreview.hidden = true;
    if (tagPreview) tagPreview.hidden = true;
    loading.hidden = true;
    titlesBtn.hidden = false;
    if (dedupBtn) dedupBtn.hidden = false;
    tagsBtn.hidden = false;
  }

  function closeAiFlow() {
    if (genBusy) {
      api.cancelOrganizeInboxTitles(genRid);
      genRid += 1;
      genBusy = false;
    }
    if (dedupBusy) {
      api.cancelFindInboxDuplicates(genRid);
      genRid += 1;
      dedupBusy = false;
    }
    if (tagBusy) {
      api.cancelSuggestInboxTags(genRid);
      genRid += 1;
      tagBusy = false;
    }
    hideOverlays();
  }

  function openMenu() {
    loading.hidden = true;
    titlesBtn.hidden = false;
    if (dedupBtn) dedupBtn.hidden = false;
    tagsBtn.hidden = false;
    titlesBtn.disabled = false;
    if (dedupBtn) dedupBtn.disabled = false;
    menu.hidden = false;
  }

  function showNoLlm(kind) {
    if (kind === 'empty-tags') {
      if (nollmTitle) nollmTitle.textContent = NOLLM_HEAD_TAGS;
      nollmDesc.textContent = NOLLM_EMPTY_TAGS;
      nollm.dataset.go = 'tags';
    } else if (kind === 'tag') {
      if (nollmTitle) nollmTitle.textContent = NOLLM_HEAD_LLM;
      nollmDesc.textContent = NOLLM_TAG;
      nollm.dataset.go = 'llm';
    } else if (kind === 'dedup') {
      if (nollmTitle) nollmTitle.textContent = NOLLM_HEAD_LLM;
      nollmDesc.textContent = NOLLM_DEDUP;
      nollm.dataset.go = 'llm';
    } else {
      if (nollmTitle) nollmTitle.textContent = NOLLM_HEAD_LLM;
      nollmDesc.textContent = NOLLM_TITLE;
      nollm.dataset.go = 'llm';
    }
    nollm.hidden = false;
  }

  function clickAiOrganize() {
    if (typeof isOrganizeMode !== 'function' || !isOrganizeMode()) return;
    const ids = typeof selectedInShown === 'function' ? selectedInShown() : [];
    if (!ids.length) {
      showToast({ type: 'warning', title: '请先选择要整理的条目' });
      return;
    }
    openMenu();
  }

  function setLoading(on, mode) {
    if (on && mode) loadingMode = mode;
    if (on) {
      loading.textContent = loadingMode === 'dedup' ? '正在查找重复…'
        : (loadingMode === 'tags' ? '正在匹配标签…' : '正在生成标题…');
    }
    loading.hidden = !on;
    titlesBtn.hidden = on;
    if (dedupBtn) dedupBtn.hidden = on;
    tagsBtn.hidden = on;
  }

  async function startGenerate() {
    if (genBusy || dedupBusy || tagBusy) return;
    const ids = selectedInShown();
    if (!ids.length) {
      closeAiFlow();
      showToast({ type: 'warning', title: '请先选择要整理的条目' });
      return;
    }
    if (!(await ensureLlmReady())) {
      menu.hidden = true;
      showNoLlm('titles');
      return;
    }
    genRid += 1;
    const rid = genRid;
    genBusy = true;
    setLoading(true, 'titles');
    menu.hidden = false;
    let result;
    try {
      result = await api.organizeInboxTitles({ rid, ids });
    } catch {
      result = { ok: false };
    }
    if (rid !== genRid) return;
    genBusy = false;
    if (!result || result.ok === false && result.code === 'cancel') {
      hideOverlays();
      return;
    }
    if (!result.ok || !Array.isArray(result.items)) {
      setLoading(false);
      hideOverlays();
      showToast({ type: 'warning', title: result && result.error ? result.error : '生成失败，请重试' });
      return;
    }
    previewRows = result.items.map((item) => ({
      id: item.id,
      current: item.current || '',
      title: item.ok ? item.title : '',
      unchanged: !!item.unchanged,
      failed: !item.ok || !!item.failed,
      checked: !(!item.ok || item.failed)
    }));
    menu.hidden = true;
    setLoading(false);
    renderPreview();
    preview.hidden = false;
    const failed = previewRows.filter((r) => r.failed).length;
    const done = previewRows.length - failed;
    if (failed) showToast({ type: 'warning', title: `${done} 项已完成，${failed} 项失败，请重试` });
  }

  function previewState() {
    const total = previewRows.length;
    const selected = previewRows.filter((r) => r.checked).length;
    const unchangedSelected = previewRows.filter((r) => r.checked && r.unchanged && !r.failed).length;
    const writable = previewRows.filter((r) => r.checked && !r.failed && !r.unchanged);
    return {
      footer: `已选 ${selected} / ${total} 项将写入（${unchangedSelected} 项无变化）`,
      canAccept: writable.length > 0,
      writable
    };
  }

  function renderPreview() {
    listEl.textContent = '';
    for (const row of previewRows) {
      const el = document.createElement('label');
      el.className = 'inbox-ai-row' + (row.failed ? ' is-failed' : '');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = row.checked;
      check.disabled = row.failed;
      check.addEventListener('change', () => {
        row.checked = check.checked;
        syncPreviewFoot();
      });
      const titles = document.createElement('span');
      titles.className = 'inbox-ai-row-titles';
      const oldt = document.createElement('span');
      oldt.className = 'inbox-ai-row-old';
      oldt.textContent = row.current || '（无标题）';
      oldt.title = row.current || '';
      const newt = document.createElement('span');
      newt.className = 'inbox-ai-row-new';
      newt.textContent = row.failed ? row.current || '（无标题）' : (row.title || row.current || '（无标题）');
      newt.title = newt.textContent;
      titles.append(oldt, newt);
      const flag = document.createElement('span');
      flag.className = 'inbox-ai-row-flag';
      if (row.failed) flag.textContent = '失败';
      else if (row.unchanged) flag.textContent = '无变化';
      el.append(check, titles, flag);
      listEl.appendChild(el);
    }
    syncPreviewFoot();
  }

  function syncPreviewFoot() {
    const state = previewState();
    summaryEl.textContent = state.footer;
    acceptBtn.disabled = acceptBusy || !state.canAccept;
  }

  async function acceptPreview() {
    const state = previewState();
    if (acceptBusy || !state.canAccept) return;
    acceptBusy = true;
    acceptBtn.disabled = true;
    let done = 0;
    let failed = 0;
    for (const row of state.writable) {
      try {
        const read = await api.readInboxEdit(row.id);
        if (!read?.ok || !read.value) { failed += 1; continue; }
        const saved = await api.saveInboxEdit(row.id, { revision: read.value.revision, displayTitle: row.title });
        if (saved?.ok) done += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    acceptBusy = false;
    if (typeof refreshInbox === 'function') await refreshInbox();
    hideOverlays();
    if (failed) showToast({ type: 'warning', title: `${done} 项已完成，${failed} 项失败，请重试` });
    else showToast({ type: 'success', title: `已更新 ${done} 项标题` });
  }

  function dedupFooterState() {
    const total = dedupGroups.length;
    const selected = dedupGroups.filter((g) => g.checked && !g.failed).length;
    let deleteCount = 0;
    for (const g of dedupGroups) {
      if (!g.checked || g.failed) continue;
      deleteCount += Math.max(0, g.items.length - 1);
    }
    return {
      footer: `已选 ${selected} / ${total} 组，将删除 ${deleteCount} 项`,
      canAccept: deleteCount > 0,
      deleteCount
    };
  }

  function formatDedupTime(iso) {
    if (typeof formatInboxTime === 'function') {
      const base = formatInboxTime(iso);
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return base || '';
      const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
      const now = new Date();
      const diff = Math.round((day(now) - day(d)) / 86400000);
      const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      if (diff === 1) return `昨天 ${hm}`;
      if (diff === 0) return hm;
      return base;
    }
    return '';
  }

  function renderDedupPreview() {
    dedupListEl.textContent = '';
    dedupGroups.forEach((group, index) => {
      const box = document.createElement('div');
      box.className = 'inbox-ai-dedup-group'
        + (group.checked ? '' : ' is-off')
        + (group.failed ? ' is-failed' : '');

      const head = document.createElement('div');
      head.className = 'inbox-ai-dedup-group-head';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = group.checked;
      check.disabled = group.failed;
      check.addEventListener('change', () => {
        group.checked = check.checked;
        renderDedupPreview();
      });
      const title = document.createElement('span');
      title.className = 'inbox-ai-dedup-group-title';
      title.textContent = `第 ${index + 1} 组 · ${TYPE_LABEL[group.type] || '文字'}`;
      const flag = document.createElement('span');
      flag.className = 'inbox-ai-dedup-group-flag';
      flag.textContent = group.failed ? '失败' : (group.source === 'llm' ? '大模型' : '本地');
      head.append(check, title, flag);
      box.appendChild(head);

      for (const item of group.items) {
        const row = document.createElement('div');
        row.className = 'inbox-ai-dedup-item';
        const label = document.createElement('span');
        label.className = 'inbox-ai-dedup-item-label';
        label.textContent = item.label || '（无标题）';
        label.title = label.textContent;
        const time = document.createElement('span');
        time.className = 'inbox-ai-dedup-item-time';
        time.textContent = formatDedupTime(item.createdAt);
        const tag = document.createElement('span');
        tag.className = 'inbox-ai-dedup-item-tag ' + (item.id === group.keepId ? 'is-keep' : 'is-drop');
        tag.textContent = item.id === group.keepId ? '保留' : '将删除';
        row.append(label, time, tag);
        if (!group.failed && group.checked) {
          row.addEventListener('click', () => {
            group.keepId = item.id;
            renderDedupPreview();
          });
        }
        box.appendChild(row);
      }
      dedupListEl.appendChild(box);
    });
    syncDedupFoot();
  }

  function syncDedupFoot() {
    const state = dedupFooterState();
    dedupSummaryEl.textContent = state.footer;
    dedupAcceptBtn.disabled = dedupAcceptBusy || !state.canAccept;
  }

  async function startDedup() {
    if (genBusy || dedupBusy || tagBusy) return;
    const ids = selectedInShown();
    if (!ids.length) {
      closeAiFlow();
      showToast({ type: 'warning', title: '请先选择要整理的条目' });
      return;
    }
    genRid += 1;
    const rid = genRid;
    dedupBusy = true;
    setLoading(true, 'dedup');
    menu.hidden = false;
    let result;
    try {
      await ensureLlmReady();
      result = await api.findInboxDuplicates({ rid, ids, llmReady: llmReady() });
    } catch {
      result = { ok: false };
    }
    if (rid !== genRid) return;
    dedupBusy = false;
    if (!result || result.ok === false && result.code === 'cancel') {
      hideOverlays();
      return;
    }
    if (!result.ok) {
      setLoading(false);
      hideOverlays();
      showToast({ type: 'warning', title: (result && result.error) || '查找失败，请重试' });
      return;
    }

    const groups = Array.isArray(result.groups) ? result.groups : [];
    const localCount = result.localCount || groups.filter((g) => g.source === 'local').length;
    const uncertain = result.uncertainCount || 0;

    if (!groups.length) {
      if (result.needsLlm || (uncertain > 0 && localCount === 0 && !llmReady())) {
        setLoading(false);
        menu.hidden = true;
        showNoLlm('dedup');
        return;
      }
      setLoading(false);
      hideOverlays();
      showToast({ type: 'info', title: '没有找到重复的收纳' });
      return;
    }

    dedupGroups = groups.map((g) => ({
      type: g.type,
      source: g.source === 'llm' ? 'llm' : 'local',
      keepId: g.keepId,
      failed: !!g.failed,
      checked: !g.failed,
      items: (g.items || []).slice()
    }));

    menu.hidden = true;
    setLoading(false);
    if (result.needsLlm && uncertain > 0) {
      dedupBanner.hidden = false;
      dedupBannerText.textContent = `还有 ${uncertain} 组拿不准`;
    } else {
      dedupBanner.hidden = true;
    }
    renderDedupPreview();
    dedupPreview.hidden = false;
  }

  async function acceptDedup() {
    const state = dedupFooterState();
    if (dedupAcceptBusy || !state.canAccept) return;
    dedupAcceptBusy = true;
    dedupAcceptBtn.disabled = true;
    const toDelete = [];
    for (const g of dedupGroups) {
      if (!g.checked || g.failed) continue;
      for (const item of g.items) {
        if (item.id !== g.keepId) toDelete.push(item.id);
      }
    }
    hideOverlays();
    if (typeof deleteInboxEntries === 'function') await deleteInboxEntries(toDelete);
    dedupAcceptBusy = false;
  }


  function tagFooterState() {
    const total = tagRows.length;
    const selected = tagRows.filter((r) => r.checked).length;
    let tagCount = 0;
    for (const row of tagRows) {
      if (!row.checked) continue;
      tagCount += (row.suggested || []).filter((t) => t.checked).length;
    }
    return {
      footer: `已选 ${selected} / ${total} 项，将添加 ${tagCount} 个标签`,
      canAccept: tagCount > 0,
      tagCount
    };
  }

  function syncTagFoot() {
    if (!tagSummaryEl) return;
    const state = tagFooterState();
    tagSummaryEl.textContent = state.footer;
    if (tagAcceptBtn) tagAcceptBtn.disabled = tagAcceptBusy;
  }

  function renderTagPreview() {
    if (!tagListEl) return;
    tagListEl.textContent = '';
    for (const row of tagRows) {
      const el = document.createElement('div');
      el.className = 'inbox-ai-tag-row' + (row.checked ? '' : ' is-off');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'inbox-ai-tag-item-check';
      check.checked = row.checked;
      check.addEventListener('change', () => {
        row.checked = check.checked;
        renderTagPreview();
      });
      const main = document.createElement('div');
      main.className = 'inbox-ai-tag-main';
      const title = document.createElement('span');
      title.className = 'inbox-ai-tag-title';
      title.textContent = row.title || '（无标题）';
      title.title = title.textContent;
      main.appendChild(title);
      if (row.existing && row.existing.length) {
        const exist = document.createElement('div');
        exist.className = 'inbox-ai-tag-existing';
        for (const name of row.existing) {
          const chip = document.createElement('span');
          chip.className = 'inbox-ai-tag-chip is-existing';
          chip.textContent = name;
          exist.appendChild(chip);
        }
        main.appendChild(exist);
      }
      if (row.suggested && row.suggested.length) {
        const sug = document.createElement('div');
        sug.className = 'inbox-ai-tag-suggested';
        for (const tag of row.suggested) {
          const chip = document.createElement('label');
          chip.className = 'inbox-ai-tag-chip is-suggest';
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.checked = tag.checked;
          box.addEventListener('change', () => {
            tag.checked = box.checked;
            syncTagFoot();
          });
          const lab = document.createElement('span');
          lab.textContent = tag.name;
          chip.append(box, lab);
          sug.appendChild(chip);
        }
        main.appendChild(sug);
      }
      const flag = document.createElement('span');
      flag.className = 'inbox-ai-tag-flag';
      flag.textContent = row.source === 'llm' ? '大模型' : '本地';
      el.append(check, main, flag);
      tagListEl.appendChild(el);
    }
    syncTagFoot();
  }

  async function startTag() {
    if (genBusy || dedupBusy || tagBusy) return;
    const ids = selectedInShown();
    if (!ids.length) {
      closeAiFlow();
      showToast({ type: 'warning', title: '请先选择要整理的条目' });
      return;
    }
    genRid += 1;
    const rid = genRid;
    tagBusy = true;
    setLoading(true, 'tags');
    menu.hidden = false;
    let result;
    try {
      await ensureLlmReady();
      result = await api.suggestInboxTags({ rid, ids, llmReady: llmReady() });
    } catch {
      result = { ok: false };
    }
    if (rid !== genRid) return;
    tagBusy = false;
    if (!result || result.ok === false && result.code === 'cancel') {
      hideOverlays();
      return;
    }
    if (!result.ok) {
      setLoading(false);
      hideOverlays();
      showToast({ type: 'warning', title: (result && result.error) || '匹配失败，请重试' });
      return;
    }
    if (result.emptyLibrary) {
      setLoading(false);
      menu.hidden = true;
      showNoLlm('empty-tags');
      return;
    }

    const items = Array.isArray(result.items) ? result.items : [];
    const uncertain = result.uncertainCount || 0;

    if (!items.length) {
      if (result.needsLlm || (uncertain > 0 && !llmReady())) {
        setLoading(false);
        menu.hidden = true;
        showNoLlm('tag');
        return;
      }
      setLoading(false);
      hideOverlays();
      showToast({ type: 'info', title: '没有可添加的标签' });
      return;
    }

    tagRows = items.map((row) => ({
      id: row.id,
      title: row.title || '',
      existing: Array.isArray(row.existing) ? row.existing.slice() : [],
      source: row.source === 'llm' ? 'llm' : 'local',
      checked: true,
      suggested: (row.suggested || []).map((name) => ({ name, checked: true }))
    }));
    tagUncertain = uncertain;

    menu.hidden = true;
    setLoading(false);
    if (result.needsLlm && uncertain > 0) {
      tagBanner.hidden = false;
      tagBannerText.textContent = `还有 ${uncertain} 项拿不准`;
    } else if (tagBanner) {
      tagBanner.hidden = true;
    }
    renderTagPreview();
    tagPreview.hidden = false;
  }

  async function acceptTag() {
    const state = tagFooterState();
    if (tagAcceptBusy) return;
    if (!state.canAccept) {
      hideOverlays();
      showToast({ type: 'info', title: '没有可添加的标签' });
      return;
    }
    tagAcceptBusy = true;
    if (tagAcceptBtn) tagAcceptBtn.disabled = true;
    const payload = [];
    for (const row of tagRows) {
      if (!row.checked) continue;
      const names = (row.suggested || []).filter((t) => t.checked).map((t) => t.name);
      if (names.length) payload.push({ id: row.id, names });
    }
    let result;
    try {
      result = await api.applyInboxSuggestedTags({ items: payload });
    } catch {
      result = { ok: false };
    }
    tagAcceptBusy = false;
    if (typeof refreshInbox === 'function') await refreshInbox();
    hideOverlays();
    if (!result || !result.ok) {
      showToast({ type: 'warning', title: (result && result.error) || '添加失败，请重试' });
      return;
    }
    const added = result.added || 0;
    if (!added) showToast({ type: 'info', title: '没有可添加的标签' });
    else showToast({ type: 'success', title: `已添加 ${added} 个标签` });
  }

  function loadPrompt() {
    promptMsg('');
    return api.getInboxOrganizePrompt().then((r) => {
      if (r && !promptDirty) promptEl.value = r.prompt;
    }).catch(() => {});
  }

  async function renderInboxOrganizeSettings() {
    await ensureLlmReady();
    $('inbox-organize-prompt-ai').disabled = !llmReady();
    if (!promptDirty) return loadPrompt();
  }

  function onOrganizePromptSaved(prompt) {
    promptMsg('');
    promptEl.value = prompt;
    promptDirty = false;
  }

  aiBtn.addEventListener('click', clickAiOrganize);
  titlesBtn.addEventListener('click', startGenerate);
  if (dedupBtn) dedupBtn.addEventListener('click', startDedup);
  if (tagsBtn) tagsBtn.addEventListener('click', startTag);
  $('inbox-ai-menu-close').addEventListener('click', closeAiFlow);
  $('inbox-ai-nollm-close').addEventListener('click', () => { nollm.hidden = true; });
  $('inbox-ai-nollm-go').addEventListener('click', () => {
    const tab = nollm.dataset.go === 'tags' ? 'tags' : 'llm';
    nollm.hidden = true;
    openSettingsView(tab);
  });
  $('inbox-ai-preview-close').addEventListener('click', closeAiFlow);
  acceptBtn.addEventListener('click', acceptPreview);
  if ($('inbox-ai-dedup-close')) $('inbox-ai-dedup-close').addEventListener('click', closeAiFlow);
  if (dedupAcceptBtn) dedupAcceptBtn.addEventListener('click', acceptDedup);
  if ($('inbox-ai-dedup-banner-go')) {
    $('inbox-ai-dedup-banner-go').addEventListener('click', () => {
      closeAiFlow();
      openSettingsView('llm');
    });
  }
  if ($('inbox-ai-tag-close')) $('inbox-ai-tag-close').addEventListener('click', closeAiFlow);
  if (tagAcceptBtn) tagAcceptBtn.addEventListener('click', acceptTag);
  if ($('inbox-ai-tag-banner-go')) {
    $('inbox-ai-tag-banner-go').addEventListener('click', () => {
      closeAiFlow();
      openSettingsView('llm');
    });
  }
  menu.addEventListener('pointerdown', (e) => { if (e.target === menu) { /* 不关 */ } });
  nollm.addEventListener('pointerdown', (e) => { if (e.target === nollm) nollm.hidden = true; });
  preview.addEventListener('pointerdown', (e) => { if (e.target === preview) { /* 不关 */ } });
  if (dedupPreview) dedupPreview.addEventListener('pointerdown', (e) => { if (e.target === dedupPreview) { /* 不关 */ } });
  if (tagPreview) tagPreview.addEventListener('pointerdown', (e) => { if (e.target === tagPreview) { /* 不关 */ } });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!menu.hidden || !preview.hidden || (dedupPreview && !dedupPreview.hidden) || (tagPreview && !tagPreview.hidden)) {
      e.preventDefault();
      e.stopPropagation();
      closeAiFlow();
    } else if (!nollm.hidden) {
      e.preventDefault();
      e.stopPropagation();
      nollm.hidden = true;
    }
  }, true);

  $('inbox-organize-prompt-save').addEventListener('click', () => {
    api.saveInboxOrganizePrompt(promptEl.value).then((r) => {
      if (r && r.ok) {
        onOrganizePromptSaved(r.prompt);
        showToast({ type: 'success', title: '提示词已保存' });
      } else promptMsg((r && r.error) || '保存失败');
    }).catch(() => promptMsg('保存失败'));
  });
  $('inbox-organize-prompt-reset').addEventListener('click', () => {
    api.resetInboxOrganizePrompt().then((r) => {
      if (r && r.ok) {
        onOrganizePromptSaved(r.prompt);
        showToast({ type: 'success', title: '已恢复默认' });
      }
    }).catch(() => {});
  });
  promptEl.addEventListener('input', () => { promptDirty = true; promptMsg(''); });
  $('inbox-organize-prompt-ai').addEventListener('click', async () => {
    if (!(await ensureLlmReady()) || typeof window.openPromptAi !== 'function') return;
    window.openPromptAi('organize');
  });

  window.renderInboxOrganizeSettings = renderInboxOrganizeSettings;
  window.onOrganizePromptSaved = onOrganizePromptSaved;
  window.closeInboxOrganizeAi = closeAiFlow;
})();
