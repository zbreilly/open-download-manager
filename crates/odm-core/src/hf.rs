//! Hugging Face Hub: list the files of a model, dataset or Space
//! repository and turn the chosen ones into downloads.
//!
//! A repository is named the way people paste it: `owner/name`,
//! `datasets/owner/name`, or any huggingface.co (or hf.co, or a mirror's)
//! address of the repository, a folder in it (`…/tree/<rev>/<folder>`) or
//! one of its files (`…/blob/<rev>/<file>`). The revision is resolved to a
//! commit first, so every file of one pull comes from the same commit.
//!
//! Each file becomes an ordinary download of its `resolve` address, saved
//! under the repository's own folder layout. Files kept in LFS or Xet carry
//! their SHA-256, which the engine checks when the download completes. An
//! access token goes in an `Authorization` header, which the engine sends
//! only to the repository's own host (never to the CDN it redirects to).
//! Which host may have which token is decided in one place, [`pick_token`].

use crate::model::{AddRequest, Checksum, HfRecord};
use crate::util;
use crate::CoreError;
use futures_util::StreamExt;
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, CONTROLS};
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, LINK, USER_AGENT};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// The Hub itself.
pub const HUB: &str = "https://huggingface.co";
/// Most files listed for one repository; the rest is left out.
pub const MAX_FILES: usize = 100_000;
/// Time allowed for one API request.
const API_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum RepoKind {
    #[default]
    Model,
    Dataset,
    Space,
}

impl RepoKind {
    /// The kind's part of an API address (`/api/models/…`).
    fn api(self) -> &'static str {
        match self {
            RepoKind::Model => "models",
            RepoKind::Dataset => "datasets",
            RepoKind::Space => "spaces",
        }
    }

    /// What goes before the repository id in a page or file address.
    fn prefix(self) -> &'static str {
        match self {
            RepoKind::Model => "",
            RepoKind::Dataset => "datasets/",
            RepoKind::Space => "spaces/",
        }
    }
}

/// A repository, as named by the user.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfRef {
    /// `https://huggingface.co`, or a mirror's origin
    pub endpoint: String,
    pub kind: RepoKind,
    /// `owner/name` (or a legacy single name such as `gpt2`)
    pub id: String,
    /// branch, tag or commit; `main` when none was given
    pub revision: String,
    /// a folder of the repository to list instead of all of it
    #[serde(default)]
    pub subpath: String,
    /// the address named one file: the one to select
    #[serde(default)]
    pub focus: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfFile {
    /// the file's path in the repository, `/`-separated
    pub path: String,
    pub size: u64,
    /// SHA-256 of the content, for files kept in LFS / Xet
    #[serde(default)]
    pub sha256: Option<String>,
    /// the git blob id of the file (for an LFS / Xet file, of its pointer)
    #[serde(default)]
    pub oid: Option<String>,
}

impl HfFile {
    /// What the Hub and the `hf` tool call the file's version: its SHA-256
    /// when it is kept in LFS / Xet, its git blob id otherwise.
    pub fn etag(&self) -> Option<&str> {
        self.sha256.as_deref().or(self.oid.as_deref())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfListing {
    /// the repository, with its id as the Hub spells it now
    pub repo: HfRef,
    /// the commit the files were listed at
    pub sha: String,
    pub private: bool,
    /// "auto" or "manual" when the repository's files need its terms accepted
    pub gated: Option<String>,
    /// why the files can't be fetched as things stand: "token-needed"
    /// (gated, and no token) or "denied" (the token was turned away)
    pub access: Option<String>,
    pub files: Vec<HfFile>,
    /// more than [`MAX_FILES`] files: the rest is not listed
    pub truncated: bool,
}

/// Is this text a Hugging Face repository address (and not a link to one
/// file's content, which downloads like any other link)?
pub fn is_repo_address(input: &str) -> bool {
    let t = input.trim();
    let Ok(u) = url::Url::parse(t) else { return false };
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    if !matches!(host.as_str(), "huggingface.co" | "www.huggingface.co" | "hf.co") {
        return false;
    }
    let segs: Vec<&str> = u.path_segments().map(|s| s.filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    if segs.contains(&"resolve") {
        return false;
    }
    parse(t, RepoKind::Model).is_ok()
}

const RESERVED_TOP: [&str; 14] = [
    "api", "docs", "blog", "login", "join", "settings", "pricing", "papers", "collections", "organizations", "posts", "learn",
    "search", "tasks",
];

/// Read a repository reference. `kind` is used when the text doesn't say
/// (a bare `owner/name`).
pub fn parse(input: &str, kind: RepoKind) -> Result<HfRef, CoreError> {
    let bad = || CoreError::BadUrl("not a Hugging Face repository; enter owner/name or the repository's address".into());
    let t = input.trim().trim_end_matches('/');
    if t.is_empty() {
        return Err(bad());
    }
    let lower = t.to_ascii_lowercase();
    let full = if lower.starts_with("http://") || lower.starts_with("https://") {
        t.to_string()
    } else if lower.starts_with("huggingface.co/") || lower.starts_with("hf.co/") || lower.starts_with("www.huggingface.co/") {
        format!("https://{t}")
    } else {
        format!("{HUB}/{}", t.trim_start_matches('/'))
    };
    let u = url::Url::parse(&full).map_err(|_| bad())?;
    if !matches!(u.scheme(), "http" | "https") || u.host_str().is_none() {
        return Err(bad());
    }
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    let endpoint = if matches!(host.as_str(), "huggingface.co" | "www.huggingface.co" | "hf.co") {
        HUB.to_string()
    } else {
        u.origin().ascii_serialization()
    };
    // segments are kept encoded: a revision such as `refs%2Fpr%2F1` is one
    // segment holding a slash
    let segs: Vec<&str> = u.path_segments().map(|s| s.filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    let mut i = 0;
    let mut kind = kind;
    match segs.first().copied() {
        Some("datasets") => (kind, i) = (RepoKind::Dataset, 1),
        Some("spaces") => (kind, i) = (RepoKind::Space, 1),
        Some("models") => (kind, i) = (RepoKind::Model, 1),
        _ => {}
    }
    let rest = &segs[i..];
    let first = rest.first().ok_or_else(bad)?;
    if i == 0 && RESERVED_TOP.contains(first) {
        return Err(bad());
    }
    let action = |s: &str| matches!(s, "tree" | "blob" | "resolve" | "raw" | "commits" | "commit" | "discussions" | "edit");
    let id_len = if rest.len() >= 2 && !action(rest[1]) { 2 } else { 1 };
    let parts: Vec<String> = rest[..id_len].iter().map(|s| decode(s)).collect();
    if !parts.iter().all(|p| valid_name(p)) {
        return Err(bad());
    }
    let id = parts.join("/");
    let mut revision = "main".to_string();
    let mut subpath = String::new();
    let mut focus = None;
    let after = &rest[id_len..];
    if let [what, rev, path @ ..] = after {
        if matches!(*what, "tree" | "blob" | "resolve" | "raw") {
            revision = decode(rev);
            // a segment may hold an escaped `/`: check the path's real parts
            let joined = path.iter().map(|s| decode(s)).collect::<Vec<_>>().join("/");
            let path: Vec<String> = joined.split('/').filter(|p| !p.is_empty()).map(String::from).collect();
            if path.iter().any(|p| p == ".." || p == "." || p.contains('\\')) {
                return Err(bad());
            }
            if *what == "tree" {
                subpath = path.join("/");
            } else if !path.is_empty() {
                // one file: list its folder, and select it
                focus = Some(path.join("/"));
                subpath = path[..path.len() - 1].join("/");
            }
        }
    }
    if revision.trim().is_empty() {
        revision = "main".into();
    }
    Ok(HfRef { endpoint, kind, id, revision, subpath, focus })
}

fn decode(s: &str) -> String {
    percent_decode_str(s).decode_utf8_lossy().into_owned()
}

/// Repository and owner names: letters, digits, `-`, `_` and `.`.
fn valid_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 96
        && s != "."
        && s != ".."
        && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// Characters escaped in one path segment (a `/` included).
const SEGMENT: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'`')
    .add(b'{')
    .add(b'}')
    .add(b'/')
    .add(b'\\')
    .add(b'[')
    .add(b']')
    .add(b'^')
    .add(b'|');

fn seg(s: &str) -> String {
    utf8_percent_encode(s, SEGMENT).to_string()
}

/// A repository path, each segment escaped.
fn path_enc(p: &str) -> String {
    p.split('/').filter(|s| !s.is_empty()).map(seg).collect::<Vec<_>>().join("/")
}

/// The address a file's content is fetched from.
pub fn file_url(r: &HfRef, rev: &str, path: &str) -> String {
    format!("{}/{}{}/resolve/{}/{}", r.endpoint, r.kind.prefix(), r.id, seg(rev), path_enc(path))
}

/// The repository's page.
pub fn page_url(r: &HfRef) -> String {
    format!("{}/{}{}", r.endpoint, r.kind.prefix(), r.id)
}

fn api_url(r: &HfRef, tail: &str) -> String {
    format!("{}/api/{}/{}/{tail}", r.endpoint, r.kind.api(), r.id)
}

/// Is `r` the Hub itself (and not a mirror)? The login token is only ever
/// sent there.
pub fn is_hub(r: &HfRef) -> bool {
    r.endpoint == HUB
}

/// The token of the Hugging Face command-line login on this computer, the
/// way the Hub's own tools find it: `HF_TOKEN`, then the token file
/// (`HF_TOKEN_PATH`, or `token` in `HF_HOME`, or `~/.cache/huggingface`).
pub fn login_token() -> Option<String> {
    let env = |k: &str| std::env::var(k).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    if let Some(t) = env("HF_TOKEN").or_else(|| env("HUGGING_FACE_HUB_TOKEN")) {
        return Some(t);
    }
    let file = env("HF_TOKEN_PATH").map(PathBuf::from).or_else(|| {
        env("HF_HOME")
            .map(PathBuf::from)
            .or_else(|| env("XDG_CACHE_HOME").map(|c| PathBuf::from(c).join("huggingface")))
            .or_else(|| dirs::home_dir().map(|h| h.join(".cache").join("huggingface")))
            .map(|d| d.join("token"))
    })?;
    let meta = std::fs::metadata(&file).ok()?;
    if !meta.is_file() || meta.len() > 4096 {
        return None;
    }
    let t = std::fs::read_to_string(file).ok()?.trim().to_string();
    (!t.is_empty() && !t.contains(char::is_whitespace)).then_some(t)
}

/// The host (and port, when it isn't the scheme's own) of the address `r`
/// is fetched from, the way a browser's address bar spells it.
pub fn host_of(r: &HfRef) -> Option<String> {
    let u = url::Url::parse(&r.endpoint).ok()?;
    let h = u.host_str()?;
    Some(match u.port() {
        Some(p) => format!("{h}:{p}"),
        None => h.to_string(),
    })
}

/// The token to use for `r`.
///
/// The Hub itself gets the one typed, else the one remembered, else (when
/// allowed) the command-line login's.
///
/// Any other host (a mirror, or whatever address was pasted) never gets the
/// remembered or the login token. It gets a typed token only when the user
/// agreed to send it to that very host (`mirror_host` names it) and the
/// address is https, so a token can't go to a host the user didn't see or
/// travel in the clear.
pub fn pick_token(
    r: &HfRef,
    typed: Option<&str>,
    saved: impl FnOnce() -> Option<String>,
    use_login: bool,
    mirror_host: Option<&str>,
) -> Option<String> {
    let typed = typed.map(str::trim).filter(|t| !t.is_empty());
    if !is_hub(r) {
        let agreed = r.endpoint.starts_with("https://")
            && host_of(r).is_some_and(|h| mirror_host.is_some_and(|m| m.trim().eq_ignore_ascii_case(&h)));
        return typed.filter(|_| agreed).map(String::from);
    }
    typed.map(String::from).or_else(saved).or_else(|| if use_login { login_token() } else { None })
}

fn headers(user_agent: &str, token: Option<&str>) -> Result<HeaderMap, CoreError> {
    let mut h = HeaderMap::new();
    if let Ok(v) = HeaderValue::from_str(user_agent) {
        h.insert(USER_AGENT, v);
    }
    if let Some(t) = token {
        let mut v = HeaderValue::from_str(&format!("Bearer {t}"))
            .map_err(|_| CoreError::Other("the access token has characters a token can't have".into()))?;
        v.set_sensitive(true);
        h.insert(AUTHORIZATION, v);
    }
    Ok(h)
}

/// The error for a failed API request.
fn api_error(status: u16, r: &HfRef, has_token: bool) -> CoreError {
    let msg = match status {
        401 if has_token => "Hugging Face did not find this repository, or your token can't open it.".to_string(),
        401 => "Hugging Face did not find this repository. Check its name; if it is private, add an access token.".to_string(),
        403 => "Your access token is not allowed to read this repository.".to_string(),
        404 => format!("Not found: check the repository name and that it has a branch, tag or commit named “{}”.", r.revision),
        429 => "Hugging Face is limiting requests from this computer; try again in a few minutes.".to_string(),
        _ => return CoreError::Http(status),
    };
    CoreError::Other(msg)
}

async fn get(client: &reqwest::Client, url: &str, h: &HeaderMap) -> Result<reqwest::Response, CoreError> {
    let fut = client.get(url).headers(h.clone()).send();
    match tokio::time::timeout(API_TIMEOUT, fut).await {
        Ok(r) => r.map_err(CoreError::from_reqwest),
        Err(_) => Err(CoreError::Network("Hugging Face took too long to answer".into())),
    }
}

/// Largest API answer read.
const MAX_ANSWER_BYTES: usize = 32 * 1024 * 1024;

async fn json<T: serde::de::DeserializeOwned>(resp: reqwest::Response) -> Result<T, CoreError> {
    let fut = async {
        let mut body = Vec::new();
        let mut stream = resp.bytes_stream();
        while let Some(chunk) = stream.next().await {
            body.extend_from_slice(&chunk.map_err(CoreError::from_reqwest)?);
            if body.len() > MAX_ANSWER_BYTES {
                return Err(CoreError::Other("Hugging Face sent an answer too large to read".into()));
            }
        }
        serde_json::from_slice(&body).map_err(|e| CoreError::Other(format!("unexpected answer from Hugging Face: {e}")))
    };
    match tokio::time::timeout(API_TIMEOUT, fut).await {
        Ok(r) => r,
        Err(_) => Err(CoreError::Network("Hugging Face took too long to answer".into())),
    }
}

#[derive(Deserialize)]
struct RevisionInfo {
    id: Option<String>,
    sha: Option<String>,
    #[serde(default)]
    private: bool,
    #[serde(default)]
    gated: serde_json::Value,
    #[serde(default)]
    disabled: bool,
}

#[derive(Deserialize)]
struct TreeEntry {
    #[serde(rename = "type")]
    kind: String,
    path: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    oid: Option<String>,
    #[serde(default)]
    lfs: Option<LfsInfo>,
}

#[derive(Deserialize)]
struct LfsInfo {
    oid: String,
    #[serde(default)]
    size: Option<u64>,
}

/// The `rel="next"` address of a `Link` header.
fn next_link(h: &HeaderMap) -> Option<String> {
    for v in h.get_all(LINK) {
        let s = v.to_str().ok()?;
        for part in s.split(',') {
            let mut bits = part.split(';');
            let target = bits.next()?.trim();
            if bits.any(|b| {
                let b = b.trim().to_ascii_lowercase();
                b == "rel=\"next\"" || b == "rel=next"
            }) {
                return Some(target.trim_start_matches('<').trim_end_matches('>').to_string());
            }
        }
    }
    None
}

/// Most pages of one listing read (the Hub sends 1,000 entries a page), so
/// a server can't keep a listing going for ever.
const MAX_PAGES: usize = 1_000;

/// Where a listing's next page is read from, given the page that named it
/// (`from`, where the answer really came from) and the repository's own
/// address (`endpoint`). The flag says whether the access token goes along.
///
/// The repository's own host gets the token. A mirror may hand its listing
/// to the Hub (a redirect, which drops the token): the pages that follow
/// are on the host that answered, and are read there without the token.
/// Any other host is not followed, and never from https down to http.
fn next_page(link: &str, from: &url::Url, endpoint: &url::Url) -> Option<(String, bool)> {
    let u = from.join(link.trim()).ok()?;
    if endpoint.scheme() == "https" && u.scheme() != "https" {
        return None;
    }
    if u.origin() == endpoint.origin() {
        Some((u.into(), true))
    } else if u.origin() == from.origin() {
        Some((u.into(), false))
    } else {
        None
    }
}

/// List the repository's files at its revision.
pub async fn list(
    client: &reqwest::Client,
    r: &HfRef,
    token: Option<&str>,
    user_agent: &str,
) -> Result<HfListing, CoreError> {
    let h = headers(user_agent, token)?;
    let has_token = token.is_some();

    let resp = get(client, &api_url(r, &format!("revision/{}", seg(&r.revision))), &h).await?;
    if !resp.status().is_success() {
        return Err(api_error(resp.status().as_u16(), r, has_token));
    }
    let info: RevisionInfo = json(resp).await?;
    if info.disabled {
        return Err(CoreError::Other("This repository has been disabled on Hugging Face.".into()));
    }
    let sha = info
        .sha
        .filter(|s| s.len() >= 7 && s.chars().all(|c| c.is_ascii_hexdigit()))
        .ok_or_else(|| CoreError::Other("Hugging Face did not say which commit this revision is.".into()))?;
    let mut repo = r.clone();
    // the Hub answers for renamed repositories too: use the current name
    if let Some(id) = info.id.filter(|id| id.split('/').all(valid_name) && id.split('/').count() <= 2) {
        repo.id = id;
    }
    let gated = match info.gated {
        serde_json::Value::String(s) if !s.is_empty() => Some(s),
        serde_json::Value::Bool(true) => Some("manual".into()),
        _ => None,
    };

    let mut tree = api_url(&repo, &format!("tree/{}", seg(&sha)));
    if !repo.subpath.is_empty() {
        tree.push('/');
        tree.push_str(&path_enc(&repo.subpath));
    }
    tree.push_str("?recursive=true&expand=false");
    let endpoint = url::Url::parse(&repo.endpoint).map_err(|_| CoreError::BadUrl(repo.endpoint.clone()))?;
    // for pages on another host than the repository's own: no token
    let mut h_open = h.clone();
    h_open.remove(AUTHORIZATION);
    let mut files = vec![];
    let mut truncated = false;
    let mut pages = 0;
    let mut next = Some((tree, true));
    while let Some((page, own)) = next.take() {
        pages += 1;
        let resp = get(client, &page, if own { &h } else { &h_open }).await?;
        if !resp.status().is_success() {
            return Err(api_error(resp.status().as_u16(), &repo, has_token));
        }
        // the listing's next page, if it is somewhere it may be read from.
        // A page that can't be followed is said (`truncated`): the listing
        // must never look whole when it isn't.
        match next_link(resp.headers()) {
            Some(link) if pages < MAX_PAGES => match next_page(&link, resp.url(), &endpoint) {
                Some(n) => next = Some(n),
                None => truncated = true,
            },
            Some(_) => truncated = true,
            None => {}
        }
        let entries: Vec<TreeEntry> = json(resp).await?;
        for e in entries {
            if e.kind != "file" {
                continue;
            }
            if files.len() >= MAX_FILES {
                truncated = true;
                next = None;
                break;
            }
            let sha256 = e
                .lfs
                .as_ref()
                .map(|l| l.oid.trim().to_ascii_lowercase())
                .filter(|o| is_hex(o, 64));
            let size = e.lfs.as_ref().and_then(|l| l.size).unwrap_or(e.size);
            let oid = e.oid.map(|o| o.trim().to_ascii_lowercase()).filter(|o| is_hex(o, 40));
            files.push(HfFile { path: e.path, size, sha256, oid });
        }
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));

    // a gated repository lists its files to anyone, but only gives them to
    // people who accepted its terms: try one byte of a file (its model
    // card stays public, so not that one)
    let probe = files
        .iter()
        .find(|f| f.sha256.is_some())
        .or_else(|| files.iter().filter(|f| !f.path.eq_ignore_ascii_case("README.md")).min_by_key(|f| f.size));
    let access = match (&gated, token) {
        (None, _) => None,
        (Some(_), None) => Some("token-needed".to_string()),
        (Some(_), Some(_)) => match probe {
            Some(f) => {
                let mut hh = h.clone();
                hh.insert(reqwest::header::RANGE, HeaderValue::from_static("bytes=0-0"));
                match get(client, &file_url(&repo, &sha, &f.path), &hh).await {
                    Ok(resp) if matches!(resp.status().as_u16(), 401 | 403) => Some("denied".to_string()),
                    _ => None,
                }
            }
            None => None,
        },
    };

    Ok(HfListing { repo, sha, private: info.private, gated, access, files, truncated })
}

/// The folder files of a pull are saved in: `base`, or `folder` inside it.
pub fn root_dir(base: &str, folder: &str) -> PathBuf {
    let folder = folder.trim();
    if folder.is_empty() {
        PathBuf::from(base.trim())
    } else {
        PathBuf::from(base.trim()).join(util::sanitize_filename(folder))
    }
}

/// Where a repository file is saved under `root`: the folder, made of the
/// file's own folders, and the file name. `None` for a path that would
/// leave `root`.
pub fn local_target(root: &Path, repo_path: &str) -> Option<(PathBuf, String)> {
    let mut parts = vec![];
    for p in repo_path.split(['/', '\\']) {
        match p {
            "" | "." => continue,
            ".." => return None,
            p => parts.push(util::sanitize_filename(p)),
        }
    }
    let name = parts.pop()?;
    let mut dir = root.to_path_buf();
    for p in parts {
        dir.push(p);
    }
    Some((dir, name))
}

fn is_hex(s: &str, len: usize) -> bool {
    s.len() == len && s.chars().all(|c| c.is_ascii_hexdigit())
}

// ---------------------------------------------------------------- records
//
// The `hf` tool, downloading into a folder (`hf download --local-dir`),
// keeps a record of each file it fetched: `.cache/huggingface/download/
// <path>.metadata`, three lines (commit, etag, the time it was written).
// It takes a file as up to date when the record is newer than the file and
// names the commit asked for or the file's current etag. The app writes the
// same records, so each tool knows the other's files.

/// Where the `hf` tool expects a repository file under `root`: its path
/// as it is. `None` when making it safe for this system changed the name
/// (the tool wouldn't look for it where the app saved it).
fn hf_target(root: &Path, repo_path: &str) -> Option<PathBuf> {
    let parts: Vec<&str> = repo_path.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == "." || *p == ".." || p.contains('\\')) {
        return None;
    }
    let (dir, name) = local_target(root, repo_path)?;
    let mut raw = root.to_path_buf();
    raw.extend(&parts);
    (raw == dir.join(name)).then_some(raw)
}

/// The `hf` tool's bookkeeping folder in a local folder.
fn hf_dir(root: &Path) -> PathBuf {
    root.join(".cache").join("huggingface")
}

fn record_path(root: &Path, repo_path: &str) -> PathBuf {
    let mut p = hf_dir(root).join("download");
    p.extend(repo_path.split('/'));
    let mut name = p.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".metadata");
    p.set_file_name(name);
    p
}

/// The tool's tag for folders backup programs may skip.
const CACHEDIR_TAG: &str = "Signature: 8a477f597d28d172789f06886806bc55\n# This file is a cache directory tag created by huggingface_hub.\n# For information about cache directory tags, see:\n#\thttps://bford.info/cachedir/\n";

/// Record that `file`, a completed download, is the repository file `rec`
/// describes. `Ok(false)`: nothing written, because the file isn't where
/// the `hf` tool would look for it (it was renamed) or the record is not
/// one the tool would read.
pub fn write_record(rec: &HfRecord, file: &Path) -> std::io::Result<bool> {
    let root = PathBuf::from(&rec.root);
    if hf_target(&root, &rec.path).as_deref() != Some(file)
        || !is_hex(&rec.commit, 40)
        || !(is_hex(&rec.etag, 40) || is_hex(&rec.etag, 64))
    {
        return Ok(false);
    }
    let dir = hf_dir(&root);
    std::fs::create_dir_all(&dir)?;
    // like the tool: keep the folder out of git and out of backups
    for (name, text) in [(".gitignore", "*"), ("CACHEDIR.TAG", CACHEDIR_TAG)] {
        let p = dir.join(name);
        if !p.exists() {
            let _ = std::fs::write(p, text);
        }
    }
    let path = record_path(&root, &rec.path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs_f64();
    // written whole and then moved into place: the tool never reads half a record
    let tmp = path.with_extension("metadata.odm-tmp");
    std::fs::write(&tmp, format!("{}\n{}\n{now:.6}\n", rec.commit, rec.etag))?;
    std::fs::rename(&tmp, &path)?;
    Ok(true)
}

/// The `hf` tool's record of a file, if there is one it would trust: the
/// file is there and was not changed after the record was written.
fn read_record(root: &Path, repo_path: &str) -> Option<(String, String)> {
    let file = hf_target(root, repo_path)?;
    let text = std::fs::read_to_string(record_path(root, repo_path)).ok()?;
    let mut lines = text.lines().map(str::trim);
    let (commit, etag, ts) = (lines.next()?, lines.next()?, lines.next()?.parse::<f64>().ok()?);
    let modified = std::fs::metadata(&file).ok()?.modified().ok()?;
    let mtime = modified.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs_f64();
    (mtime - 1.0 <= ts).then(|| (commit.to_string(), etag.to_string()))
}

/// A repository file already saved where a pull would put it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFile {
    pub size: u64,
    /// what the download record (the app's or the `hf` tool's) says: the
    /// version listed at `sha` (`true`), another one (`false`), or there is
    /// no record to go by (`None`)
    pub current: Option<bool>,
}

/// Each file of a listing (at commit `sha`) already saved under `root`.
pub fn existing(root: &Path, files: &[HfFile], sha: &str) -> Vec<Option<LocalFile>> {
    files
        .iter()
        .map(|f| {
            let (dir, name) = local_target(root, &f.path)?;
            let m = std::fs::metadata(dir.join(name)).ok()?;
            if !m.is_file() {
                return None;
            }
            let current = read_record(root, &f.path)
                .map(|(commit, etag)| commit.eq_ignore_ascii_case(sha) || f.etag().is_some_and(|e| e.eq_ignore_ascii_case(&etag)));
            Some(LocalFile { size: m.len(), current })
        })
        .collect()
}

/// Files to fetch from a listed repository, and where to put them.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfPull {
    pub repo: HfRef,
    pub sha: String,
    pub files: Vec<HfFile>,
    /// the folder to save in
    pub base_dir: String,
    /// a folder for the repository inside it (empty: straight into `base_dir`)
    #[serde(default)]
    pub folder: String,
    #[serde(default)]
    pub start: bool,
    #[serde(default)]
    pub queue_id: Option<String>,
    #[serde(default)]
    pub connections: Option<u32>,
}

/// One download per file. Files whose path would leave the folder are
/// left out.
pub fn requests(p: &HfPull, token: Option<&str>) -> Result<Vec<AddRequest>, CoreError> {
    if p.base_dir.trim().is_empty() {
        return Err(CoreError::Other("choose a folder to save the repository in".into()));
    }
    if !p.sha.chars().all(|c| c.is_ascii_hexdigit()) || p.sha.len() < 7 {
        return Err(CoreError::Other("list the repository's files again".into()));
    }
    let ep = url::Url::parse(&p.repo.endpoint).map_err(|_| CoreError::BadUrl(p.repo.endpoint.clone()))?;
    if !matches!(ep.scheme(), "http" | "https") || !p.repo.id.split('/').all(valid_name) {
        return Err(CoreError::BadUrl(p.repo.endpoint.clone()));
    }
    let root = root_dir(&p.base_dir, &p.folder);
    let auth: Vec<(String, String)> = token.map(|t| vec![("Authorization".to_string(), format!("Bearer {t}"))]).unwrap_or_default();
    let short = &p.sha[..p.sha.len().min(7)];
    let mut out = vec![];
    for f in &p.files {
        let Some((dir, name)) = local_target(&root, &f.path) else { continue };
        // the `hf` tool's record, written when the file is complete (only
        // for a file at the very path the tool would look for it)
        let record = match (f.etag(), hf_target(&root, &f.path)) {
            (Some(etag), Some(_)) if is_hex(&p.sha, 40) => Some(HfRecord {
                root: root.to_string_lossy().into_owned(),
                path: f.path.clone(),
                commit: p.sha.to_ascii_lowercase(),
                etag: etag.to_ascii_lowercase(),
            }),
            _ => None,
        };
        out.push(AddRequest {
            url: file_url(&p.repo, &p.sha, &f.path),
            file_name: Some(name),
            save_dir: Some(dir.to_string_lossy().into_owned()),
            queue_id: p.queue_id.clone(),
            start: p.start,
            connections: p.connections,
            headers: auth.clone(),
            checksum: f.sha256.clone().map(|h| Checksum { algo: "sha256".into(), expected: h }),
            // pulling a repository again brings its files up to date
            on_exists: Some("overwrite".into()),
            description: Some(format!("{} @ {short}: {}", p.repo.id, f.path)),
            total_bytes: Some(f.size).filter(|s| *s > 0),
            hf_record: record,
            ..Default::default()
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> HfRef {
        parse(s, RepoKind::Model).unwrap()
    }

    #[test]
    fn parses_names_and_addresses() {
        let r = p("openai-community/gpt2");
        assert_eq!((r.endpoint.as_str(), r.kind, r.id.as_str(), r.revision.as_str()), (HUB, RepoKind::Model, "openai-community/gpt2", "main"));
        assert_eq!(p("gpt2").id, "gpt2");
        assert_eq!(p("https://huggingface.co/openai-community/gpt2/").id, "openai-community/gpt2");
        assert_eq!(p("hf.co/openai-community/gpt2").endpoint, HUB);

        let d = p("datasets/stanfordnlp/imdb");
        assert_eq!((d.kind, d.id.as_str()), (RepoKind::Dataset, "stanfordnlp/imdb"));
        let d = parse("stanfordnlp/imdb", RepoKind::Dataset).unwrap();
        assert_eq!(d.kind, RepoKind::Dataset);
        let s = p("https://huggingface.co/spaces/gradio/hello_world");
        assert_eq!((s.kind, s.id.as_str()), (RepoKind::Space, "gradio/hello_world"));

        let t = p("https://huggingface.co/datasets/stanfordnlp/imdb/tree/refs%2Fconvert%2Fparquet/plain_text");
        assert_eq!((t.revision.as_str(), t.subpath.as_str(), t.focus.as_deref()), ("refs/convert/parquet", "plain_text", None));

        let b = p("https://huggingface.co/openai-community/gpt2/blob/main/onnx/decoder_model.onnx");
        assert_eq!((b.subpath.as_str(), b.focus.as_deref()), ("onnx", Some("onnx/decoder_model.onnx")));
        let b = p("https://huggingface.co/gpt2/blob/v1/config.json");
        assert_eq!((b.id.as_str(), b.revision.as_str(), b.subpath.as_str()), ("gpt2", "v1", ""));

        let m = p("https://hf-mirror.com/openai-community/gpt2");
        assert_eq!(m.endpoint, "https://hf-mirror.com");
        assert!(!is_hub(&m));
    }

    #[test]
    fn refuses_what_is_not_a_repository() {
        for s in ["", "https://huggingface.co/", "https://huggingface.co/docs/hub", "a b/c", "ftp://huggingface.co/a/b",
            "https://huggingface.co/a/b/tree/main/x%2F..%2F..%2Fetc", "https://huggingface.co/a/b/blob/main/..%5Cx"] {
            assert!(parse(s, RepoKind::Model).is_err(), "{s}");
        }
    }

    #[test]
    fn repo_addresses() {
        assert!(is_repo_address("https://huggingface.co/openai-community/gpt2"));
        assert!(is_repo_address("https://huggingface.co/datasets/stanfordnlp/imdb/tree/main"));
        assert!(!is_repo_address("https://huggingface.co/openai-community/gpt2/resolve/main/config.json"));
        assert!(!is_repo_address("https://example.com/openai-community/gpt2"));
        assert!(!is_repo_address("https://huggingface.co/docs"));
    }

    #[test]
    fn file_addresses_are_escaped() {
        let r = p("datasets/a/b");
        assert_eq!(file_url(&r, "abc1234", "dir one/x#1.bin"), "https://huggingface.co/datasets/a/b/resolve/abc1234/dir%20one/x%231.bin");
        let r = p("a/b");
        assert_eq!(file_url(&r, "refs/pr/1", "c.json"), "https://huggingface.co/a/b/resolve/refs%2Fpr%2F1/c.json");
    }

    #[test]
    fn files_stay_inside_the_folder() {
        let root = Path::new("/dl/repo");
        assert_eq!(local_target(root, "onnx/model.onnx"), Some((root.join("onnx"), "model.onnx".into())));
        assert_eq!(local_target(root, "a.json"), Some((root.to_path_buf(), "a.json".into())));
        assert_eq!(local_target(root, "./x//y.txt"), Some((root.join("x"), "y.txt".into())));
        assert_eq!(local_target(root, "../evil"), None);
        assert_eq!(local_target(root, "a/../../evil"), None);
        assert_eq!(local_target(root, "a\\..\\evil"), None);
        assert_eq!(local_target(root, ""), None);
        let (d, n) = local_target(root, "c:/con.txt").unwrap();
        assert_eq!((d, n.as_str()), (root.join("c_"), "_con.txt"));
    }

    #[test]
    fn requests_carry_layout_checksum_and_token() {
        let pull = HfPull {
            repo: p("a/b"),
            sha: "0123456789abcdef0123456789abcdef01234567".into(),
            files: vec![
                HfFile { path: "w/model.safetensors".into(), size: 10, sha256: Some("ab".repeat(32)), oid: None },
                HfFile { path: "../x".into(), size: 1, sha256: None, oid: None },
                HfFile { path: "README.md".into(), size: 0, sha256: None, oid: Some("cd".repeat(20)) },
            ],
            base_dir: "/dl".into(),
            folder: "b".into(),
            start: true,
            queue_id: None,
            connections: Some(8),
        };
        let reqs = requests(&pull, Some("hf_x")).unwrap();
        assert_eq!(reqs.len(), 2);
        let r = &reqs[0];
        assert_eq!(r.url, "https://huggingface.co/a/b/resolve/0123456789abcdef0123456789abcdef01234567/w/model.safetensors");
        assert_eq!(PathBuf::from(r.save_dir.as_deref().unwrap()), Path::new("/dl").join("b").join("w"));
        assert_eq!(r.file_name.as_deref(), Some("model.safetensors"));
        assert_eq!(r.checksum.as_ref().map(|c| c.algo.as_str()), Some("sha256"));
        assert_eq!(r.headers, vec![("Authorization".to_string(), "Bearer hf_x".to_string())]);
        assert_eq!(r.total_bytes, Some(10));
        assert!(reqs[1].checksum.is_none() && reqs[1].total_bytes.is_none());
        // the `hf` tool's record: the SHA-256 of an LFS file, the blob id of another
        let rec = reqs[0].hf_record.as_ref().unwrap();
        assert_eq!((rec.path.as_str(), rec.etag.as_str()), ("w/model.safetensors", "ab".repeat(32).as_str()));
        assert_eq!(PathBuf::from(&rec.root), Path::new("/dl").join("b"));
        assert_eq!(reqs[1].hf_record.as_ref().unwrap().etag, "cd".repeat(20));
        assert!(requests(&HfPull { base_dir: " ".into(), ..pull.clone() }, None).is_err());
        assert!(requests(&pull, None).unwrap()[0].headers.is_empty());
    }

    #[test]
    fn token_choice() {
        let hub = p("a/b");
        let mirror = p("https://hf-mirror.com/a/b");
        let saved = || Some("hf_saved".to_string());
        assert_eq!(pick_token(&hub, Some(" hf_typed "), saved, false, None).as_deref(), Some("hf_typed"));
        assert_eq!(pick_token(&hub, Some(""), saved, false, None).as_deref(), Some("hf_saved"));
        assert_eq!(pick_token(&hub, None, || None, false, None), None);
        // a mirror never gets the remembered or the login token
        assert_eq!(pick_token(&mirror, None, saved, true, Some("hf-mirror.com")), None);
        // and a typed one only when the user agreed to send it to that host
        assert_eq!(pick_token(&mirror, Some("hf_typed"), saved, true, None), None);
        assert_eq!(pick_token(&mirror, Some("hf_typed"), saved, true, Some("huggingface.co")), None);
        assert_eq!(pick_token(&mirror, Some("hf_typed"), saved, true, Some("HF-Mirror.com")).as_deref(), Some("hf_typed"));
        // a look-alike of the Hub is a mirror like any other
        let fake = p("https://huggingface.co.example.net/a/b");
        assert_eq!(pick_token(&fake, Some("hf_typed"), saved, true, Some("huggingface.co")), None);
        assert_eq!(host_of(&fake).as_deref(), Some("huggingface.co.example.net"));
        // never over plain http, agreed or not
        let plain = p("http://mirror.example:8080/a/b");
        assert_eq!(host_of(&plain).as_deref(), Some("mirror.example:8080"));
        assert_eq!(pick_token(&plain, Some("hf_typed"), saved, true, Some("mirror.example:8080")), None);
        let port = p("https://mirror.example:8443/a/b");
        assert_eq!(pick_token(&port, Some("hf_typed"), saved, true, Some("mirror.example")), None);
        assert_eq!(pick_token(&port, Some("hf_typed"), saved, true, Some("mirror.example:8443")).as_deref(), Some("hf_typed"));
    }

    #[test]
    fn records_like_the_hf_tool() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("repo");
        let commit = "0123456789abcdef0123456789abcdef01234567".to_string();
        let file = root.join("onnx").join("model.onnx");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, b"weights").unwrap();
        let f = HfFile { path: "onnx/model.onnx".into(), size: 7, sha256: Some("ab".repeat(32)), oid: None };
        // no record yet: nothing to go by but the size
        assert_eq!(existing(&root, std::slice::from_ref(&f), &commit), vec![Some(LocalFile { size: 7, current: None })]);

        let rec = HfRecord { root: root.to_string_lossy().into(), path: f.path.clone(), commit: commit.clone(), etag: "ab".repeat(32) };
        assert!(write_record(&rec, &file).unwrap());
        let text = std::fs::read_to_string(root.join(".cache/huggingface/download/onnx/model.onnx.metadata")).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!((lines[0], lines[1]), (commit.as_str(), "ab".repeat(32).as_str()));
        assert!(lines[2].parse::<f64>().unwrap() > 1.7e9);
        assert_eq!(std::fs::read_to_string(root.join(".cache/huggingface/.gitignore")).unwrap(), "*");
        assert!(root.join(".cache/huggingface/CACHEDIR.TAG").is_file());

        // the same commit, or another commit where the file didn't change: current
        assert_eq!(existing(&root, std::slice::from_ref(&f), &commit)[0].as_ref().unwrap().current, Some(true));
        let other = "f".repeat(40);
        assert_eq!(existing(&root, std::slice::from_ref(&f), &other)[0].as_ref().unwrap().current, Some(true));
        // another commit where it did change: outdated, whatever its size
        let changed = HfFile { sha256: Some("ef".repeat(32)), ..f.clone() };
        assert_eq!(existing(&root, &[changed], &other)[0].as_ref().unwrap().current, Some(false));

        // a file changed after its record was written: the record is not trusted
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(60);
        std::fs::File::options().write(true).open(&file).unwrap().set_modified(later).unwrap();
        assert_eq!(existing(&root, std::slice::from_ref(&f), &commit)[0].as_ref().unwrap().current, None);

        // a file saved under another name than the tool would look for: no record
        let renamed = HfRecord { path: "onnx/model:1.onnx".into(), ..rec.clone() };
        assert!(!write_record(&renamed, &root.join("onnx").join("model_1.onnx")).unwrap());
        assert!(!write_record(&rec, &root.join("elsewhere.onnx")).unwrap());
        assert!(!write_record(&HfRecord { commit: "main".into(), ..rec }, &file).unwrap());
    }

    #[test]
    fn link_header() {
        let mut h = HeaderMap::new();
        h.insert(LINK, HeaderValue::from_static("<https://huggingface.co/api/x?cursor=a%3D>; rel=\"next\""));
        assert_eq!(next_link(&h).as_deref(), Some("https://huggingface.co/api/x?cursor=a%3D"));
        assert!(next_link(&HeaderMap::new()).is_none());
    }

    #[test]
    fn next_pages() {
        let u = |s: &str| url::Url::parse(s).unwrap();
        let hub = u("https://huggingface.co");
        let page = u("https://huggingface.co/api/models/a/b/tree/abc?recursive=true");
        // the repository's own host: followed, with the token (a relative address too)
        assert_eq!(
            next_page("https://huggingface.co/api/x?cursor=2", &page, &hub),
            Some(("https://huggingface.co/api/x?cursor=2".into(), true))
        );
        assert_eq!(next_page("/api/x?cursor=2", &page, &hub), Some(("https://huggingface.co/api/x?cursor=2".into(), true)));
        // another host: not followed
        assert_eq!(next_page("https://elsewhere.example/api/x?cursor=2", &page, &hub), None);
        // a mirror that handed its listing to the Hub: followed there, without the token
        let mirror = u("https://hf-mirror.com");
        assert_eq!(
            next_page("https://huggingface.co/api/x?cursor=2", &page, &mirror),
            Some(("https://huggingface.co/api/x?cursor=2".into(), false))
        );
        assert_eq!(next_page("https://elsewhere.example/api/x", &page, &mirror), None);
        // never from https down to http
        assert_eq!(next_page("http://huggingface.co/api/x?cursor=2", &page, &hub), None);
        assert_eq!(next_page("http://hf-mirror.com/api/x", &u("http://hf-mirror.com/api/y"), &mirror), None);
    }

    /// Against the live Hub: `cargo test -p odm-core --lib hf -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn live_hub() {
        let c = crate::client::build_client(&crate::model::Settings::default()).unwrap();
        let l = list(&c, &p("gpt2"), None, "odm-test").await.unwrap();
        assert_eq!(l.repo.id, "openai-community/gpt2");
        assert!(l.files.iter().any(|f| f.path == "model.safetensors" && f.sha256.is_some() && f.size > 1_000_000));
        assert!(l.files.iter().any(|f| f.path.starts_with("onnx/")));
        assert!(l.access.is_none() && l.gated.is_none());

        let sub = list(&c, &p("https://huggingface.co/openai-community/gpt2/tree/main/onnx"), None, "odm-test").await.unwrap();
        assert!(!sub.files.is_empty() && sub.files.iter().all(|f| f.path.starts_with("onnx/")));

        // more than one page (1000 entries a page)
        let big = list(&c, &p("datasets/HuggingFaceFW/fineweb"), None, "odm-test").await.unwrap();
        assert!(big.files.len() > 1000, "{}", big.files.len());

        let g = list(&c, &p("meta-llama/Llama-3.1-8B"), None, "odm-test").await.unwrap();
        assert_eq!(g.access.as_deref(), Some("token-needed"));
        let g = list(&c, &p("meta-llama/Llama-3.1-8B"), Some("hf_not_a_real_token"), "odm-test").await.unwrap();
        assert_eq!(g.access.as_deref(), Some("denied"));

        assert!(list(&c, &p("odm-nobody-xyz/nothing-here"), None, "odm-test").await.is_err());
        assert!(list(&c, &p("openai-community/gpt2/tree/no-such-branch"), None, "odm-test").await.is_err());
    }
}
