//! Pulling a Hugging Face repository with the engine, against the live Hub.
//! Needs the network, so it only runs when asked:
//! `cargo test -p odm-core --test hf_live -- --ignored`

use odm_core::hf;
use odm_core::*;
use std::time::{Duration, Instant};

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn pulls_a_repository() {
    let dir = tempfile::tempdir().unwrap();
    let m = Manager::open(&dir.path().join("odm.db")).unwrap();
    let mut s = m.settings();
    s.default_folder = dir.path().join("dl").to_string_lossy().into_owned();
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
    let have = hf::existing(&root, &files.iter().map(|f| f.path.clone()).collect::<Vec<_>>());
    assert_eq!(have, files.iter().map(|f| Some(f.size)).collect::<Vec<_>>());
}
