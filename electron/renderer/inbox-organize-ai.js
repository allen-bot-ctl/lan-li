'use strict';
// 0.1.96 整理页「AI 整理」与设置 › 收纳「整理标题」。
(function () {
  const $ = (id) => document.getElementById(id);
  const menu = $('inbox-ai-menu');
  const nollm = $('inbox-ai-nollm');
  const preview = $('inbox-ai-preview');
  const loading = $('inbox-ai-loading');
  const listEl = $('inbox-ai-preview-list');
  const summaryEl = $('inbox-ai-preview-summary');
  const acceptBtn = $('inbox-ai-preview-accept');
  const promptEl = $('inbox-organize-prompt');
  const promptErr = $('inbox-organize-prompt-err');
  const aiBtn = $('inbox-ai-btn');
  const titlesBtn = $('inbox-ai-titles');
  const tagsBtn = $('inbox-ai-tags');

  let promptDirty = false;
  let previewRows = [];
  let genRid = 0;
  let genBusy = false;
  let acceptBusy = false;

  function promptMsg(text) {
    promptErr.textContent = text || '';
    promptErr.hidden = !text;
  }

  function llmReady() {
    return typeof window.isLlmReady === 'function' ? window.isLlmReady() : false;
  }

  function hideOverlays() {
    menu.hidden = true;
    nollm.hidden = true;
    preview.hidden = true;
    loading.hidden = true;
    titlesBtn.hidden = false;
    tagsBtn.hidden = false;
  }

  function closeAiFlow() {
    if (genBusy) {
      api.cancelOrganizeInboxTitles(genRid);
      genRid += 1;
      genBusy = false;
    }
    hideOverlays();
  }

  function openMenu() {
    loading.hidden = true;
    titlesBtn.hidden = false;
    tagsBtn.hidden = false;
    titlesBtn.disabled = false;
    menu.hidden = false;
  }

  function clickAiOrganize() {
    if (typeof isOrganizeMode !== 'function' || !isOrganizeMode()) return;
    const ids = typeof selectedInShown === 'function' ? selectedInShown() : [];
    if (!ids.length) {
      showToast({ type: 'warning', title: '请先选择要整理的条目' });
      return;
    }
    if (!llmReady()) {
      nollm.hidden = false;
      return;
    }
    openMenu();
  }

  function setLoading(on) {
    loading.hidden = !on;
    titlesBtn.hidden = on;
    tagsBtn.hidden = on;
  }

  async function startGenerate() {
    if (genBusy) return;
    const ids = selectedInShown();
    if (!ids.length) {
      closeAiFlow();
      showToast({ type: 'warning', title: '请先选择要整理的条目' });
      return;
    }
    genRid += 1;
    const rid = genRid;
    genBusy = true;
    setLoading(true);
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

  function loadPrompt() {
    promptMsg('');
    return api.getInboxOrganizePrompt().then((r) => {
      if (r && !promptDirty) promptEl.value = r.prompt;
    }).catch(() => {});
  }

  function renderInboxOrganizeSettings() {
    $('inbox-organize-prompt-ai').disabled = !llmReady();
    if (!promptDirty) return loadPrompt();
    return Promise.resolve();
  }

  function onOrganizePromptSaved(prompt) {
    promptMsg('');
    promptEl.value = prompt;
    promptDirty = false;
  }

  aiBtn.addEventListener('click', clickAiOrganize);
  titlesBtn.addEventListener('click', startGenerate);
  tagsBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
  $('inbox-ai-menu-close').addEventListener('click', closeAiFlow);
  $('inbox-ai-nollm-close').addEventListener('click', () => { nollm.hidden = true; });
  $('inbox-ai-nollm-go').addEventListener('click', () => {
    nollm.hidden = true;
    openSettingsView('llm');
  });
  $('inbox-ai-preview-close').addEventListener('click', closeAiFlow);
  acceptBtn.addEventListener('click', acceptPreview);
  menu.addEventListener('pointerdown', (e) => { if (e.target === menu) { /* 不关 */ } });
  nollm.addEventListener('pointerdown', (e) => { if (e.target === nollm) nollm.hidden = true; });
  preview.addEventListener('pointerdown', (e) => { if (e.target === preview) { /* 不关 */ } });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!menu.hidden || !preview.hidden) {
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
  $('inbox-organize-prompt-ai').addEventListener('click', () => {
    if (!llmReady() || typeof window.openPromptAi !== 'function') return;
    window.openPromptAi('organize');
  });

  window.renderInboxOrganizeSettings = renderInboxOrganizeSettings;
  window.onOrganizePromptSaved = onOrganizePromptSaved;
  window.closeInboxOrganizeAi = closeAiFlow;
})();
