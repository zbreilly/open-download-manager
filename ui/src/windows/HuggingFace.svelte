<script lang="ts">
  import { onMount } from 'svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { listen } from '@tauri-apps/api/event';
  import { open as openDialog } from '@tauri-apps/plugin-dialog';
  import Icon from '../lib/Icon.svelte';
  import FileBadge from '../components/FileBadge.svelte';
  import * as f from '../lib/format';
  import { api, errText, type HfKind, type HfListing, type Queue, type Settings } from '../lib/ipc';

  let { params }: { params: any } = $props();
  const win = getCurrentWindow();

  /** Rows drawn at once; a filter narrows the rest down. */
  const MAX_ROWS = 2000;

  let settings = $state<Settings | null>(null);
  let queues = $state<Queue[]>([]);
  let input = $state('');
  let kind = $state<HfKind>('model');
  let revision = $state('');
  let token = $state('');
  /** Which tokens there are; the tokens themselves stay in the app's engine. */
  let auth = $state<{ login: boolean; saved: 'saved' | 'locked' | null }>({ login: false, saved: null });
  let useLogin = $state(true);
  let remember = $state(false);
  let tokenNote = $state('');
  /** The host other than huggingface.co the user said may have the typed token ('' = none). */
  let mirrorOk = $state('');
  let busy = $state(false);
  let err = $state('');
  let listing = $state<HfListing | null>(null);
  /** `have`: the size of a file already saved there; `current`: what its download record says (null: none). */
  type Row = { path: string; size: number; sha256: string | null; oid: string | null; ext: string; on: boolean; have: number | null; current: boolean | null };
  let rows = $state<Row[]>([]);
  let filterText = $state('');
  let baseDir = $state('');
  let folder = $state('');
  let queueId = $state('');

  /** `*` and `?` patterns, several separated by spaces; plain text matches anywhere. */
  function matcher(text: string): ((path: string) => boolean) | null {
    const words = text.trim().split(/[\s,;]+/).filter(Boolean);
    if (!words.length) return null;
    const tests = words.map((w) => {
      if (!/[*?]/.test(w)) {
        const l = w.toLowerCase();
        return (p: string) => p.toLowerCase().includes(l);
      }
      const re = new RegExp('^' + w.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
      // a pattern without a folder matches file names in any folder
      return w.includes('/') ? (p: string) => re.test(p) : (p: string) => re.test(p) || re.test(p.slice(p.lastIndexOf('/') + 1));
    });
    return (p) => tests.some((t) => t(p));
  }

  const HUB = 'https://huggingface.co';
  /**
   * The host a full address in the repository field names, when it isn't
   * the Hub: a mirror, or whatever was pasted. Only for asking whether the
   * typed token may go there; the engine decides for itself where a token
   * goes, and sends none to a host that wasn't agreed to by name.
   */
  function mirrorOf(text: string): { host: string; secure: boolean } | null {
    const t = text.trim();
    if (!/^https?:\/\//i.test(t)) return null;
    try {
      const u = new URL(t);
      if (/^((www\.)?huggingface\.co|hf\.co)$/i.test(u.hostname)) return null;
      return { host: u.host, secure: u.protocol === 'https:' };
    } catch { return null; }
  }
  const mirror = $derived(mirrorOf(input));
  /** The host the listed files come from, when it isn't the Hub. */
  const listHost = $derived.by(() => {
    if (!listing || listing.repo.endpoint === HUB) return null;
    try { return new URL(listing.repo.endpoint).host; } catch { return listing.repo.endpoint; }
  });

  const match = $derived(matcher(filterText));
  const visible = $derived(match ? rows.filter((r) => match(r.path)) : rows);
  const shown = $derived(visible.slice(0, MAX_ROWS));
  const chosen = $derived(rows.filter((r) => r.on));
  const chosenBytes = $derived(chosen.reduce((n, r) => n + r.size, 0));
  const totalBytes = $derived(rows.reduce((n, r) => n + r.size, 0));
  const saved = $derived(rows.filter((r) => isSaved(r)).length);
  /** Selected files that would take the place of a different file already there. */
  const replacing = $derived(chosen.filter((r) => r.have !== null && !isSaved(r)).length);

  /** This version is already saved: its download record says so, or, with no record, the size matches. */
  function isSaved(r: Row) {
    if (r.have === null) return false;
    return r.current ?? r.have === r.size;
  }

  function extOf(p: string) {
    const n = p.slice(p.lastIndexOf('/') + 1);
    const i = n.lastIndexOf('.');
    return i > 0 ? n.slice(i + 1).toUpperCase().slice(0, 4) : 'FILE';
  }

  /** The text to look up: the revision field applies to a bare name. */
  function lookup() {
    const t = input.trim();
    const rev = revision.trim();
    if (!rev || /\/(tree|blob|resolve)\//.test(t)) return t;
    return `${t.replace(/\/+$/, '')}/tree/${encodeURIComponent(rev)}`;
  }

  async function run() {
    if (!input.trim() || busy) return;
    err = '';
    busy = true;
    try {
      const l = await api.hfList(lookup(), kind, token.trim() || null, auth.login && useLogin, mirrorOk || null);
      listing = l;
      if (remember && token.trim()) await saveToken();
      kind = l.repo.kind;
      folder = l.repo.id.split('/').pop() || l.repo.id;
      const focus = l.repo.focus;
      rows = l.files.map((x) => ({ ...x, oid: x.oid ?? null, ext: extOf(x.path), on: focus ? x.path === focus : true, have: null, current: null }));
      if (!rows.length) err = l.repo.subpath ? 'That folder has no files.' : 'This repository has no files.';
      else if (focus && !rows.some((r) => r.on)) err = `“${focus}” is not in this revision.`;
      freshPending = true;
      await checkSaved();
    } catch (e) {
      listing = null;
      rows = [];
      err = errText(e);
    } finally {
      busy = false;
    }
  }

  let checkSeq = 0;
  /** A new listing, whose saved files start unselected once they are known. */
  let freshPending = false;
  /** Which files are already saved where this pull would put them. */
  async function checkSaved() {
    const seq = ++checkSeq;
    if (!rows.length) return;
    try {
      if (!listing) return;
      const have = await api.hfExisting(baseDir.trim(), folder.trim(),
        rows.map((r) => ({ path: r.path, size: r.size, sha256: r.sha256, oid: r.oid })), listing.sha);
      if (seq !== checkSeq) return;
      rows.forEach((r, i) => {
        r.have = have[i]?.size ?? null;
        r.current = have[i]?.current ?? null;
        if (freshPending && isSaved(r)) r.on = false;
      });
      freshPending = false;
    } catch {}
  }

  // the place changed: look again (after typing stops)
  let placeTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    void baseDir; void folder;
    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => checkSaved(), 350);
    return () => clearTimeout(placeTimer);
  });

  /** Keep the typed token (sealed by the system), then clear it from the window. */
  async function saveToken() {
    tokenNote = '';
    try {
      await api.hfSaveToken(token.trim());
      auth.saved = 'saved';
      token = '';
      remember = false;
    } catch (e) {
      tokenNote = `The token was used but not remembered: ${errText(e)}`;
    }
  }

  async function forgetToken() {
    tokenNote = '';
    try {
      await api.hfSaveToken('');
      auth.saved = null;
    } catch (e) {
      tokenNote = errText(e);
    }
  }

  function setShown(on: boolean) {
    visible.forEach((r) => (r.on = on));
  }
  function onlyShown() {
    const keep = new Set(visible);
    rows.forEach((r) => (r.on = keep.has(r)));
  }

  async function add(start: boolean) {
    if (!listing || !chosen.length || busy) return;
    if (!baseDir.trim()) { err = 'Choose a folder to save the repository in.'; return; }
    busy = true;
    err = '';
    try {
      await api.hfPull({
        repo: listing.repo, sha: listing.sha,
        files: chosen.map((r) => ({ path: r.path, size: r.size, sha256: r.sha256, oid: r.oid })),
        baseDir: baseDir.trim(), folder: folder.trim(), start,
        queueId: queueId || (start ? null : 'main'), connections: settings?.defaultConnections,
      }, token.trim() || null, auth.login && useLogin, mirrorOk || null);
      await win.close();
    } catch (e) {
      err = errText(e);
      busy = false;
    }
  }

  function applyParams(p: any) {
    if (!p) return;
    if (typeof p.repo === 'string' && p.repo.trim()) {
      input = p.repo.trim();
      revision = '';
      run();
    }
  }

  onMount(() => {
    const cleanups: (() => void)[] = [];
    (async () => {
      [settings, queues, auth] = await Promise.all([api.getSettings(), api.listQueues(), api.hfAuth().catch(() => auth)]);
      if (!baseDir) baseDir = settings?.defaultFolder ?? '';
      applyParams(params);
      const un = await listen('view_params', (e) => applyParams(e.payload));
      const k = (e: KeyboardEvent) => { if (e.key === 'Escape') win.close(); };
      window.addEventListener('keydown', k);
      cleanups.push(() => { un(); window.removeEventListener('keydown', k); });
    })();
    return () => cleanups.forEach((c) => c());
  });
</script>

<div class="dialog">
  <div class="dialog-head">
    <Icon name="batch-download" size={20} />
    <h1>Hugging Face repository</h1>
  </div>
  <div class="dialog-body">
    <div class="row">
      <label class="field" style="flex:1">
        <span>Repository</span>
        <input class="input mono" bind:value={input} placeholder="owner/name or https://huggingface.co/…" spellcheck="false"
          onkeydown={(e) => e.key === 'Enter' && run()} />
      </label>
      <label class="field">
        <span>Type</span>
        <select class="select" bind:value={kind} title="Used when the address doesn't say">
          <option value="model">Model</option>
          <option value="dataset">Dataset</option>
          <option value="space">Space</option>
        </select>
      </label>
      <label class="field rev">
        <span>Branch, tag or commit</span>
        <input class="input mono" bind:value={revision} placeholder="main" spellcheck="false" onkeydown={(e) => e.key === 'Enter' && run()} />
      </label>
      <button class="btn primary" style="align-self:flex-end" disabled={busy || !input.trim()} onclick={run}>{busy && !listing ? 'Listing…' : 'List files'}</button>
    </div>
    <div class="row">
      <label class="field" style="flex:1">
        <span>Access token <span class="muted">(for private and gated repositories)</span></span>
        <input class="input mono" type="password" bind:value={token} spellcheck="false" autocomplete="off"
          placeholder={auth.saved === 'saved' ? 'Using your saved token (type one to use another)' : 'hf_…'} />
      </label>
      {#if token.trim()}
        <label class="check login" title="Kept encrypted by the system (Windows data protection, or the Keychain / keyring) and sent to huggingface.co only">
          <input type="checkbox" bind:checked={remember} />{auth.saved ? 'Remember instead of the saved one' : 'Remember this token'}
        </label>
      {:else if auth.saved}
        <span class="login saved">
          <span class="tag" class:warn={auth.saved === 'locked'}
            title={auth.saved === 'locked' ? "The system keychain didn't unlock, so the saved token can't be used in this session" : 'Kept encrypted by the system; sent to huggingface.co only'}>
            {auth.saved === 'locked' ? 'Saved token locked' : 'Token saved'}</span>
          <button class="btn link small" onclick={forgetToken}>Forget</button>
        </span>
      {:else if auth.login}
        <label class="check login" title="The token saved by the Hugging Face command-line tools (hf auth login), sent to huggingface.co only">
          <input type="checkbox" bind:checked={useLogin} />Use my Hugging Face CLI login
        </label>
      {/if}
    </div>
    {#if mirror && token.trim()}
      <label class="check" title="A token is only sent to huggingface.co unless you say otherwise here. Whoever runs this address can use a token you send it.">
        <input type="checkbox" checked={mirrorOk === mirror.host} disabled={!mirror.secure}
          onchange={(e) => (mirrorOk = e.currentTarget.checked ? (mirror?.host ?? '') : '')} />
        <span>{#if mirror.secure}Send this token to <span class="mono">{mirror.host}</span>, which is not huggingface.co
          {:else}<span class="mono">{mirror.host}</span> is not a secure (https) address, so the token is not sent to it{/if}</span>
      </label>
    {/if}
    {#if tokenNote}<div class="warnline"><Icon name="warning" size={14} />{tokenNote}</div>{/if}

    {#if err}<div class="errbox">{err}</div>{/if}

    {#if listing}
      <div class="summary">
        <span class="mono">{listing.repo.kind === 'model' ? '' : `${listing.repo.kind}s/`}{listing.repo.id}</span>
        <span class="muted small mono" title={listing.sha}>{listing.repo.revision} @ {listing.sha.slice(0, 7)}{listing.repo.subpath ? ` · ${listing.repo.subpath}/` : ''}</span>
        <span class="muted small">{rows.length.toLocaleString()} files · {f.bytes(totalBytes)}</span>
        {#if listing.private}<span class="muted small">Private</span>{/if}
      </div>
      {#if listHost}
        <div class="warnline"><Icon name="warning" size={14} /><span>These files are listed and fetched from <span class="mono">{listHost}</span>, not from huggingface.co.
          {#if token.trim() && mirrorOk !== listHost}The token you typed was not sent to it.{/if}</span></div>
      {/if}
      {#if listing.access === 'token-needed'}
        <div class="warnline"><Icon name="warning" size={14} />This repository is gated: accept its terms on its Hugging Face page, then add an access token.</div>
      {:else if listing.access === 'denied'}
        <div class="warnline"><Icon name="warning" size={14} />Hugging Face turned the token away for this gated repository: accept its terms on its page, or check the token.</div>
      {/if}
      {#if listing.truncated}
        <div class="warnline"><Icon name="warning" size={14} />The repository has more files than can be listed; enter a folder address (…/tree/main/folder) to see the rest.</div>
      {/if}
    {/if}

    <div class="listhead">
      <span class="muted small">{chosen.length.toLocaleString()} of {rows.length.toLocaleString()} selected{chosen.length ? ` · ${f.bytes(chosenBytes)}` : ''}{saved ? ` · ${saved.toLocaleString()} already saved` : ''}</span>
      <button class="btn link small" disabled={!rows.length} onclick={() => setShown(true)}>{match ? 'Select these' : 'Select all'}</button>
      <button class="btn link small" disabled={!rows.length} onclick={() => setShown(false)}>{match ? 'Deselect these' : 'None'}</button>
      {#if match}<button class="btn link small" onclick={onlyShown}>Only these</button>{/if}
      <span class="spacer"></span>
      <input class="input filt mono" bind:value={filterText} placeholder="Filter: *.safetensors *.json" spellcheck="false"
        title="Text or patterns (* and ?), several separated by spaces" />
    </div>
    <div class="list card">
      {#each shown as r (r.path)}
        <label class="item">
          <input type="checkbox" bind:checked={r.on} />
          <FileBadge ext={r.ext} />
          <span class="ellipsis mono nm" title={r.path}>{r.path}</span>
          <span class="muted small tagcell">{#if isSaved(r)}<span class="tag" title={r.current ? 'This version is already saved there (its download record says so)' : 'A file of this size is already saved there (no download record to confirm its version)'}>Saved</span>{:else if r.have !== null}<span class="tag warn" title={r.current === false ? 'An older version is saved there; it will be replaced' : 'A different file of this name is saved there; it will be replaced'}>Replace</span>{/if}</span>
          <span class="mono muted small sz">{f.bytes(r.size)}</span>
        </label>
      {:else}
        <div class="muted empty">{busy ? 'Listing files…' : listing ? 'No files match the filter.' : 'Enter a repository and press List files.'}</div>
      {/each}
      {#if visible.length > shown.length}
        <div class="muted small more">{(visible.length - shown.length).toLocaleString()} more files not shown: narrow the list with the filter.</div>
      {/if}
    </div>

    {#if replacing}
      <div class="warnline"><Icon name="warning" size={14} /><span>{replacing.toLocaleString()} selected {replacing === 1 ? 'file takes' : 'files take'} the place of a different file already in this folder. A file that Hugging Face has a SHA-256 for is only replaced once the new copy passes that check.</span></div>
    {/if}
    <div class="row">
      <label class="field" style="flex:2">
        <span>Save to</span>
        <div class="row">
          <input class="input mono" style="flex:1" bind:value={baseDir} spellcheck="false" />
          <button class="btn" onclick={async () => { const p = await openDialog({ directory: true, defaultPath: baseDir || settings?.defaultFolder || undefined }); if (p) baseDir = p as string; }}>Browse</button>
        </div>
      </label>
      <label class="field" style="flex:1">
        <span>In a folder named</span>
        <input class="input mono" bind:value={folder} placeholder="(none)" spellcheck="false" />
      </label>
      <label class="field" style="flex:1">
        <span>Queue</span>
        <select class="select" bind:value={queueId}>
          <option value="">None (start now)</option>
          {#each queues as q}<option value={q.id}>{q.name}</option>{/each}
        </select>
      </label>
    </div>
  </div>
  <div class="dialog-foot">
    <span class="muted small">The repository's folders are kept. Files are checked against their SHA-256 when Hugging Face has one.</span>
    <span class="spacer"></span>
    <button class="btn c-violet" disabled={!chosen.length || busy} onclick={() => add(false)}><Icon name="add-to-queue" size={15} />Add to queue</button>
    <button class="btn" onclick={() => win.close()}>Cancel</button>
    <button class="btn primary" disabled={!chosen.length || busy} onclick={() => add(true)}>Download {chosen.length ? chosen.length.toLocaleString() : ''}</button>
  </div>
</div>

<style>
  .row { display: flex; gap: 10px; align-items: flex-start; flex-wrap: wrap; }
  .rev { width: 170px; }
  .login { align-self: flex-end; height: 36px; font-size: var(--fs-sm); }
  .saved { display: flex; align-items: center; gap: 8px; }
  .small { font-size: var(--fs-sm); }
  .summary { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
  .listhead { display: flex; align-items: center; gap: 12px; }
  .filt { height: 30px; width: 260px; }
  .list { flex: 1; min-height: 200px; overflow: auto; background: var(--surface-sunken); }
  .item { display: grid; grid-template-columns: 16px 34px minmax(0, 1fr) 64px 84px; gap: 10px; align-items: center; padding: 6px 12px; border-bottom: 1px solid var(--border-subtle); }
  .item:hover { background: var(--hover); }
  .nm { font-weight: 500; }
  .sz { text-align: right; }
  .tagcell { text-align: right; }
  .tag { padding: 1px 7px; border-radius: var(--r-pill); background: var(--success-soft, var(--tint)); color: var(--success); font-size: 11px; }
  .tag.warn { background: var(--warning-soft, var(--tint)); color: var(--warning); }
  .empty { padding: 30px; text-align: center; }
  .more { padding: 10px 12px; text-align: center; }
</style>
