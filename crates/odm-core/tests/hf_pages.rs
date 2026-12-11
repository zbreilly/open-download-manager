//! Listing a Hugging Face repository page by page: which pages are
//! followed, which of them get the access token, and that a listing that
//! could not be read to its end says so.

use odm_core::hf;
use odm_core::*;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const SHA: &str = "0123456789abcdef0123456789abcdef01234567";

/// Status, extra headers and body of an answer.
type Answer = (u16, Vec<(String, String)>, String);
/// What each request asked for: its path (query included) and its
/// `Authorization` header.
type Seen = Arc<Mutex<Vec<(String, Option<String>)>>>;

/// A small HTTP server. `answer` is given the server's own address and the
/// request's path.
async fn serve(answer: impl Fn(&str, &str) -> Answer + Send + Sync + 'static) -> (String, Seen) {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let seen: Seen = Default::default();
    let (seen2, base2, answer) = (seen.clone(), base.clone(), Arc::new(answer));
    tokio::spawn(async move {
        loop {
            let Ok((mut s, _)) = l.accept().await else { continue };
            let (seen, base, answer) = (seen2.clone(), base2.clone(), answer.clone());
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 4096];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut chunk).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => buf.extend_from_slice(&chunk[..n]),
                    }
                }
                let head = String::from_utf8_lossy(&buf).into_owned();
                let path = head.split_whitespace().nth(1).unwrap_or("/").to_string();
                let auth = head.lines().find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    k.eq_ignore_ascii_case("authorization").then(|| v.trim().to_string())
                });
                seen.lock().unwrap().push((path.clone(), auth));
                let (status, headers, body) = answer(&base, &path);
                let mut out = format!(
                    "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n",
                    body.len()
                );
                for (k, v) in headers {
                    out.push_str(&format!("{k}: {v}\r\n"));
                }
                out.push_str("\r\n");
                out.push_str(&body);
                let _ = s.write_all(out.as_bytes()).await;
                let _ = s.shutdown().await;
            });
        }
    });
    (base, seen)
}

/// The Hub's answers for the repository `a/b`: its revision, and a listing
/// of two pages. `link` gives the address the first page names as the next.
fn hub(link: impl Fn(&str) -> String + Send + Sync + 'static) -> impl Fn(&str, &str) -> Answer + Send + Sync + 'static {
    move |base, path| {
        if path.starts_with("/api/models/a/b/revision/") {
            (200, vec![], format!(r#"{{"id":"a/b","sha":"{SHA}"}}"#))
        } else if path.contains("cursor=2") {
            (200, vec![], r#"[{"type":"file","path":"two.bin","size":2}]"#.into())
        } else if path.starts_with(&format!("/api/models/a/b/tree/{SHA}")) {
            (
                200,
                vec![("link".into(), format!("<{}>; rel=\"next\"", link(base)))],
                r#"[{"type":"directory","path":"d","size":0},{"type":"file","path":"one.bin","size":1}]"#.into(),
            )
        } else {
            (404, vec![], "{}".into())
        }
    }
}

fn client() -> reqwest::Client {
    let s = Settings { proxy_mode: "none".into(), ..Default::default() };
    client::build_client(&s).unwrap()
}

fn names(l: &hf::HfListing) -> Vec<&str> {
    l.files.iter().map(|f| f.path.as_str()).collect()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pages_on_the_repositorys_own_host_are_followed_with_the_token() {
    // a relative address, as a server may send it
    let (base, seen) = serve(hub(|_| format!("/api/models/a/b/tree/{SHA}?cursor=2"))).await;
    let r = hf::parse(&format!("{base}/a/b"), hf::RepoKind::Model).unwrap();
    let l = hf::list(&client(), &r, Some("tok"), "odm-test").await.unwrap();
    assert_eq!(names(&l), ["one.bin", "two.bin"]);
    assert!(!l.truncated);
    let seen = seen.lock().unwrap();
    assert_eq!(seen.len(), 3, "{seen:?}");
    assert!(seen.iter().all(|(_, auth)| auth.as_deref() == Some("Bearer tok")), "{seen:?}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_mirror_that_hands_its_listing_on_is_read_to_the_end_without_the_token() {
    // the "Hub": names its own address for the next page
    let (hub_base, hub_seen) = serve(hub(|base| format!("{base}/api/models/a/b/tree/{SHA}?cursor=2"))).await;
    // the mirror: sends every request on to it
    let to = hub_base.clone();
    let (mirror, mirror_seen) = serve(move |_, path| (307, vec![("location".into(), format!("{to}{path}"))], String::new())).await;

    let r = hf::parse(&format!("{mirror}/a/b"), hf::RepoKind::Model).unwrap();
    let l = hf::list(&client(), &r, Some("tok"), "odm-test").await.unwrap();
    // the whole listing, not just its first page
    assert_eq!(names(&l), ["one.bin", "two.bin"]);
    assert!(!l.truncated);
    assert_eq!(l.repo.endpoint, mirror);
    // the token went to the host it was given for, and to no other
    assert!(mirror_seen.lock().unwrap().iter().all(|(_, auth)| auth.as_deref() == Some("Bearer tok")));
    let hub_seen = hub_seen.lock().unwrap();
    assert!(hub_seen.iter().any(|(p, _)| p.contains("cursor=2")), "{hub_seen:?}");
    assert!(hub_seen.iter().all(|(_, auth)| auth.is_none()), "{hub_seen:?}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_page_on_another_host_is_not_followed_and_the_listing_says_so() {
    let (other, other_seen) = serve(|_, _| (200, vec![], "[]".into())).await;
    let next = format!("{other}/api/models/a/b/tree/{SHA}?cursor=2");
    let (base, _) = serve(hub(move |_| next.clone())).await;
    let r = hf::parse(&format!("{base}/a/b"), hf::RepoKind::Model).unwrap();
    let l = hf::list(&client(), &r, Some("tok"), "odm-test").await.unwrap();
    assert_eq!(names(&l), ["one.bin"]);
    assert!(l.truncated, "a listing cut short must say so");
    assert!(other_seen.lock().unwrap().is_empty(), "the other host was asked");
}
