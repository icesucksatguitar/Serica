//! Page captures (tab previews, and the page drawn under UI that covers it),
//! kept as JPEG bytes and served to the UI over the `sericacap` protocol:
//! `sericacap://localhost/<tab id>/<version>.jpg` (WebKit's form of Tauri's
//! custom protocols).
//!
//! They used to travel as base64 data URLs inside IPC replies: a capture is
//! 150 KB-1 MB, and parsing that string cost the UI's main thread 40-60 ms
//! per tab switch. An image URL is loaded and decoded off the main thread.
use parking_lot::Mutex;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

const MAX_PREVIEWS: usize = 16;
/// And at most this many bytes in all (full-window JPEGs run 150 KB-1 MB):
/// the oldest go first, the newest always stays.
const MAX_BYTES: usize = 8 * 1024 * 1024;

#[derive(Default)]
pub struct Previews {
    /// Tab id -> (version, JPEG bytes). Its own small lock: the protocol
    /// handler runs on the main thread and must never wait on the host lock.
    map: Mutex<HashMap<String, (u64, Arc<Vec<u8>>)>>,
    seq: AtomicU64,
}

fn url(tab_id: &str, ver: u64) -> String {
    format!("sericacap://localhost/{tab_id}/{ver}.jpg")
}

impl Previews {
    /// Stores a capture of `tab_id` and evicts the oldest past `MAX_PREVIEWS`
    /// entries or `MAX_BYTES` in all.
    pub fn put(&self, tab_id: &str, jpeg: Vec<u8>) -> String {
        let ver = self.seq.fetch_add(1, Ordering::Relaxed) + 1;
        let mut map = self.map.lock();
        map.insert(tab_id.to_string(), (ver, Arc::new(jpeg)));
        let total = |m: &HashMap<String, (u64, Arc<Vec<u8>>)>| m.values().map(|(_, b)| b.len()).sum::<usize>();
        while map.len() > MAX_PREVIEWS || (map.len() > 1 && total(&map) > MAX_BYTES) {
            let Some(oldest) = map.iter().min_by_key(|(_, (v, _))| *v).map(|(k, _)| k.clone()) else {
                break;
            };
            map.remove(&oldest);
        }
        url(tab_id, ver)
    }

    pub fn contains(&self, tab_id: &str) -> bool {
        self.map.lock().contains_key(tab_id)
    }

    /// URL of the latest capture of `tab_id`.
    pub fn url(&self, tab_id: &str) -> Option<String> {
        self.map.lock().get(tab_id).map(|(v, _)| url(tab_id, *v))
    }

    pub fn remove(&self, tab_id: &str) {
        self.map.lock().remove(tab_id);
    }

    /// Serves `/<tab id>/<version>.jpg` (the latest capture of that tab).
    pub fn serve(&self, request: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
        let path = request.uri().path().trim_start_matches('/');
        let tab = path.split('/').next().unwrap_or("");
        let bytes = self.map.lock().get(tab).map(|(_, b)| b.clone());
        let builder = tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*");
        match bytes {
            Some(b) => builder
                .status(200)
                .header("Content-Type", "image/jpeg")
                .header("Cache-Control", "private, max-age=31536000, immutable")
                .body(b.as_ref().clone()),
            None => builder.status(404).body(Vec::new()),
        }
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
    }
}
