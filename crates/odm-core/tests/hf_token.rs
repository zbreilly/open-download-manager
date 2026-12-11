//! The remembered Hugging Face token: kept sealed, read back, forgotten.

use odm_core::{hf, Manager};

#[test]
fn remembers_and_forgets_the_token() {
    let dir = tempfile::tempdir().unwrap();
    let m = Manager::open(&dir.path().join("odm.db")).unwrap();
    assert_eq!(m.hf_token(), None);
    assert_eq!(m.hf_token_state(), None);

    m.set_hf_token(Some("  hf_secret123  ")).unwrap();
    assert_eq!(m.hf_token().as_deref(), Some("hf_secret123"));
    assert_eq!(m.hf_token_state(), Some("saved"));
    // the windows' own key-value commands read "ui." keys only, and what is
    // stored is sealed where the system can seal it
    let stored = m.kv_get("hf.token").unwrap();
    if cfg!(windows) {
        assert!(!stored.contains("hf_secret123"), "{stored}");
    }

    // still there after the app is opened again
    drop(m);
    let m = Manager::open(&dir.path().join("odm.db")).unwrap();
    assert_eq!(m.hf_token().as_deref(), Some("hf_secret123"));

    m.set_hf_token(None).unwrap();
    assert_eq!(m.hf_token(), None);
    assert_eq!(m.hf_token_state(), None);
    m.set_hf_token(Some("   ")).unwrap();
    assert_eq!(m.hf_token(), None);
}

/// A pull puts the token in each download's request headers. The engine
/// keeps it; what a window is given has the header's name and no value.
#[test]
fn a_downloads_token_stays_in_the_engine() {
    let dir = tempfile::tempdir().unwrap();
    let m = Manager::open(&dir.path().join("odm.db")).unwrap();
    let pull = hf::HfPull {
        repo: hf::parse("a/b", hf::RepoKind::Model).unwrap(),
        sha: "0123456789abcdef0123456789abcdef01234567".into(),
        files: vec![hf::HfFile { path: "config.json".into(), size: 10, sha256: None, oid: None }],
        base_dir: dir.path().join("dl").to_string_lossy().into_owned(),
        folder: "b".into(),
        start: false,
        queue_id: None,
        connections: None,
    };
    let req = hf::requests(&pull, Some("hf_secret123")).unwrap().remove(0);
    let id = m.add(req).unwrap();

    let kept = m.get(&id).unwrap();
    assert_eq!(kept.headers, vec![("Authorization".to_string(), "Bearer hf_secret123".to_string())]);
    let shown = kept.for_window();
    assert_eq!(shown.headers, vec![("Authorization".to_string(), String::new())]);
    assert!(!serde_json::to_string(&shown).unwrap().contains("hf_secret123"));
    for d in m.list() {
        assert!(!serde_json::to_string(&d.for_window()).unwrap().contains("hf_secret123"));
    }
}
