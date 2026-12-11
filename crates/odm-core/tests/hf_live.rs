//! Pulling a Hugging Face repository with the engine, against the live Hub.
//! Needs the network, so it only runs when asked:
//! `cargo test -p odm-core --test hf_live -- --ignored`

use odm_core::hf;
use odm_core::*;
use std::time::{Duration, Instant};

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn pulls_a_repository() {
    // ODM_HF_LIVE_DIR keeps the files, to try the `hf` tool on them after
    let tmp = tempfile::tempdir().unwrap();
    let dir_path = std::env::var("ODM_HF_LIVE_DIR").map(std::path::PathBuf::from).unwrap_or_else(|_| tmp.path().to_path_buf());
    std::fs::create_dir_all(&dir_path).unwrap();
    let m = Manager::open(&dir_path.join("odm.db")).unwrap();
    let mut s = m.settings();
    s.default_folder = dir_path.join("dl").to_string_lossy().into_owned();
    s.proxy_mode = "none".into();
    m.save_settings(s.clone()).unwrap();
    m.start_background();

    let client = client::build_client(&s).unwrap();
    let r = hf::parse("https://huggingface.co/hf-internal-testing/tiny-random-gpt2", hf::RepoKind::Model).unwrap();
    let l = hf::list(&client, &r, None, &s.user_agent).await.unwrap();
    // a small LFS file (checked against its SHA-256) and two ordinary ones
    let files: Vec<hf::HfFile> = l
        .files
        .iter()
        .filter(|f| matches!(f.path.as_str(), "model.safetensors" | "config.json" | "vocab.json"))
        .cloned()
        .collect();
    assert_eq!(files.len(), 3);
    assert!(files.iter().any(|f| f.sha256.is_some()));

    let pull = hf::HfPull {
        repo: l.repo.clone(),
        sha: l.sha.clone(),
        files: files.clone(),
        base_dir: s.default_folder.clone(),
        folder: "tiny-random-gpt2".into(),
        start: true,
        queue_id: None,
        connections: Some(4),
    };
    let ids: Vec<String> = hf::requests(&pull, None).unwrap().into_iter().map(|q| m.add(q).unwrap()).collect();

    let t = Instant::now();
    loop {
        let all: Vec<Download> = ids.iter().map(|id| m.get(id).unwrap()).collect();
        if let Some(d) = all.iter().find(|d| d.status == Status::Error) {
            panic!("{} failed: {:?}", d.file_name, d.error);
        }
        if all.iter().all(|d| d.status == Status::Complete) {
            for d in &all {
                let f = files.iter().find(|f| f.path == d.file_name).unwrap();
                assert_eq!(std::fs::metadata(d.final_path()).unwrap().len(), f.size, "{}", f.path);
                if f.sha256.is_some() {
                    assert_eq!(d.checksum_ok, Some(true), "{}", f.path);
                }
            }
            break;
        }
        assert!(t.elapsed() < Duration::from_secs(120), "timed out");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let root = hf::root_dir(&pull.base_dir, &pull.folder);
    assert!(root.join("model.safetensors").is_file());
    // each file has the `hf` tool's record, naming its commit and version
    for f in &files {
        let rec = std::fs::read_to_string(root.join(".cache/huggingface/download").join(format!("{}.metadata", f.path))).unwrap();
        let lines: Vec<&str> = rec.lines().collect();
        assert_eq!((lines[0], lines[1]), (l.sha.as_str(), f.etag().unwrap()), "{}", f.path);
    }
    let have = hf::existing(&root, &files, &l.sha);
    assert_eq!(have, files.iter().map(|f| Some(hf::LocalFile { size: f.size, current: Some(true) })).collect::<Vec<_>>());
}

/// The other way round: files the `hf` tool downloaded into a folder are
/// known as up to date. Needs the `hf` command; skipped without it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore]
async fn knows_the_hf_tools_files() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("repo");
    let ran = std::process::Command::new("hf")
        .args(["download", "hf-internal-testing/tiny-random-gpt2", "config.json", "model.safetensors", "--local-dir"])
        .arg(&root)
        // a public repository: never the user's own login
        .env("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")
        .env("HF_HUB_DISABLE_PROGRESS_BARS", "1")
        .output();
    match ran {
        Ok(o) if o.status.success() => {}
        Ok(o) => panic!("hf download failed: {}", String::from_utf8_lossy(&o.stderr)),
        Err(_) => {
            eprintln!("the hf command is not installed: skipped");
            return;
        }
    }
    let s = Settings::default();
    let client = client::build_client(&s).unwrap();
    let r = hf::parse("hf-internal-testing/tiny-random-gpt2", hf::RepoKind::Model).unwrap();
    let l = hf::list(&client, &r, None, &s.user_agent).await.unwrap();
    let pick = |p: &str| l.files.iter().find(|f| f.path == p).unwrap().clone();
    let files = vec![pick("config.json"), pick("model.safetensors"), pick("vocab.json")];
    let have = hf::existing(&root, &files, &l.sha);
    assert_eq!(have[0].as_ref().unwrap().current, Some(true));
    assert_eq!(have[1].as_ref().unwrap().current, Some(true));
    assert_eq!(have[2], None);
    // the same file at another commit, changed there: not current
    let other = hf::HfFile { oid: Some("0".repeat(40)), ..files[0].clone() };
    assert_eq!(hf::existing(&root, &[other], &"f".repeat(40))[0].as_ref().unwrap().current, Some(false));
}
