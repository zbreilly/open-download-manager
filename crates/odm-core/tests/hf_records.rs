//! A pulled file waiting in a queue keeps what it needs to write the `hf`
//! tool's record when it completes, across a restart of the app.

use odm_core::{hf, Manager};

#[test]
fn a_queued_file_keeps_its_record_across_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("odm.db");
    let m = Manager::open(&db).unwrap();
    let sha = "0123456789abcdef0123456789abcdef01234567";
    let pull = hf::HfPull {
        repo: hf::parse("a/b", hf::RepoKind::Model).unwrap(),
        sha: sha.into(),
        files: vec![hf::HfFile { path: "sub/config.json".into(), size: 10, sha256: None, oid: Some("ab".repeat(20)) }],
        base_dir: dir.path().join("dl").to_string_lossy().into_owned(),
        folder: "b".into(),
        start: false,
        queue_id: Some("main".into()),
        connections: None,
    };
    let id = m.add(hf::requests(&pull, None).unwrap().remove(0)).unwrap();
    drop(m);

    let m = Manager::open(&db).unwrap();
    let rec = m.get(&id).unwrap().hf_record.expect("kept with the queued download");
    assert_eq!((rec.path.as_str(), rec.commit.as_str(), rec.etag.as_str()), ("sub/config.json", sha, "ab".repeat(20).as_str()));
    assert_eq!(std::path::PathBuf::from(rec.root), dir.path().join("dl").join("b"));
}
