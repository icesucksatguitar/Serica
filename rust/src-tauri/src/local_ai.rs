//! Local models (Ollama, LM Studio), reached from the backend.
//!
//! The AI panel used to call them from the page, but a page's requests carry
//! Serica's origin (`http://tauri.localhost`), which Ollama refuses with 403
//! unless OLLAMA_ORIGINS is set, and LM Studio only answers with CORS turned
//! on. From here there is no origin, so both work as installed. Replies are
//! streamed to the UI as `serica:local-ai` events and can be stopped.

use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

const LMSTUDIO: &str = "http://127.0.0.1:1234";
const EVENT: &str = "serica:local-ai";

/// Replies being written, by request id, with their stop flag.
static RUNNING: Lazy<Mutex<HashMap<String, Arc<AtomicBool>>>> = Lazy::new(|| Mutex::new(HashMap::new()));

/// Ollama's address: OLLAMA_HOST if set (`0.0.0.0`, `:11500`, `host:port`,
/// `http://host:port`), else 127.0.0.1:11434. A wildcard host is reached
/// on 127.0.0.1.
pub fn ollama_base(env: Option<&str>) -> String {
    let raw = env.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("127.0.0.1:11434");
    let (scheme, rest) = match raw.split_once("://") {
        Some((s, r)) => (s, r),
        None => ("http", raw),
    };
    let rest = rest.trim_end_matches('/');
    let (host, port) = match rest.rsplit_once(':') {
        Some((h, p)) if p.chars().all(|c| c.is_ascii_digit()) && !p.is_empty() => (h, p),
        _ => (rest, "11434"),
    };
    let host = match host {
        "" | "0.0.0.0" | "::" | "[::]" => "127.0.0.1",
        h => h,
    };
    format!("{scheme}://{host}:{port}")
}

fn client(timeout: Option<Duration>) -> reqwest::Client {
    // Loopback only: Windows takes about 2 s to refuse a closed port, so a
    // short connect timeout keeps "not running" quick.
    let mut b = reqwest::Client::builder().no_proxy().connect_timeout(Duration::from_millis(700));
    if let Some(t) = timeout {
        b = b.timeout(t);
    }
    b.build().unwrap_or_default()
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel {
    pub name: String,
    pub runtime: &'static str,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalScan {
    pub ollama: bool,
    pub lmstudio: bool,
    pub models: Vec<LocalModel>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Chunk<'a> {
    id: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    delta: Option<String>,
    done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

/// Which runtimes answer, and their models.
#[tauri::command]
pub async fn local_ai_scan() -> LocalScan {
    // Both are on this PC: a runtime that is up answers at once, and one
    // that is not should not hold the panel up.
    let c = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_millis(700))
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap_or_default();
    let ollama = ollama_base(std::env::var("OLLAMA_HOST").ok().as_deref());
    let (o, l) = tokio::join!(c.get(format!("{ollama}/api/tags")).send(), c.get(format!("{LMSTUDIO}/v1/models")).send());
    let mut models = Vec::new();
    let mut ollama_on = false;
    if let Ok(r) = o {
        if r.status().is_success() {
            ollama_on = true;
            if let Ok(v) = r.json::<serde_json::Value>().await {
                for m in v["models"].as_array().into_iter().flatten() {
                    if let Some(n) = m["name"].as_str().or_else(|| m["model"].as_str()) {
                        models.push(LocalModel { name: n.to_string(), runtime: "ollama" });
                    }
                }
            }
        }
    }
    let mut lm_on = false;
    if let Ok(r) = l {
        if r.status().is_success() {
            lm_on = true;
            if let Ok(v) = r.json::<serde_json::Value>().await {
                for m in v["data"].as_array().into_iter().flatten() {
                    if let Some(n) = m["id"].as_str() {
                        models.push(LocalModel { name: n.to_string(), runtime: "lmstudio" });
                    }
                }
            }
        }
    }
    LocalScan { ollama: ollama_on, lmstudio: lm_on, models }
}

/// One runtime after `local_ai_start`: `running` (it already answered),
/// `started` (Serica started it), `missing` (not installed), `failed`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStart {
    pub state: &'static str,
    /// For `failed`: what went wrong, in words for the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalStart {
    pub ollama: RuntimeStart,
    pub lmstudio: RuntimeStart,
}

/// One start at a time (the panel may be opened twice quickly).
static STARTING: Lazy<tokio::sync::Mutex<()>> = Lazy::new(|| tokio::sync::Mutex::new(()));

/// How long a runtime gets to answer after it was started.
const START_WAIT: Duration = Duration::from_secs(15);

async fn answers(url: &str) -> bool {
    matches!(client(Some(Duration::from_secs(2))).get(url).send().await, Ok(r) if r.status().is_success())
}

async fn lists_models(tags: &str) -> bool {
    let Ok(r) = client(Some(Duration::from_secs(2))).get(tags).send().await else { return false };
    let Ok(v) = r.json::<serde_json::Value>().await else { return false };
    v["models"].as_array().is_some_and(|m| !m.is_empty())
}

async fn wait_up(url: &str) -> bool {
    let until = std::time::Instant::now() + START_WAIT;
    while std::time::Instant::now() < until {
        if answers(url).await {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(400)).await;
    }
    false
}

/// The first of `names` found on PATH.
fn on_path(names: &[&str]) -> Option<std::path::PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.is_file())
}

fn env_path(var: &str, rest: &[&str]) -> Option<std::path::PathBuf> {
    let mut p = std::path::PathBuf::from(std::env::var_os(var)?);
    for r in rest {
        p.push(r);
    }
    p.is_file().then_some(p)
}

/// Runs a program in the background, without a console window.
/// Starts a runtime on its own: through `cmd /c start`, so its parent is a
/// cmd that exits at once. Started directly it would be Serica's child: it
/// would be counted as part of Serica (Settings › Performance) and ended
/// with Serica's process tree.
fn spawn_hidden(program: &std::path::Path, args: &[&str]) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let quote = |a: &str| format!("\"{}\"", a.replace('"', ""));
        let line = std::iter::once(quote(&program.to_string_lossy())).chain(args.iter().map(|a| quote(a))).collect::<Vec<_>>().join(" ");
        let status = std::process::Command::new("cmd")
            .raw_arg(format!("/d /c start \"\" /b {line}"))
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status()?;
        if !status.success() {
            return Err(std::io::Error::other(format!("start exited with {status}")));
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new(program)
            .args(args)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map(drop)
    }
}

async fn start_ollama() -> RuntimeStart {
    let base = ollama_base(std::env::var("OLLAMA_HOST").ok().as_deref());
    let tags = format!("{base}/api/tags");
    if answers(&tags).await {
        return RuntimeStart { state: "running", detail: None };
    }
    // The tray app starts the server as Ollama does at sign-in; without it,
    // the server alone.
    let app = env_path("LOCALAPPDATA", &["Programs", "Ollama", "ollama app.exe"]);
    let cli = on_path(&["ollama.exe", "ollama"]).or_else(|| env_path("LOCALAPPDATA", &["Programs", "Ollama", "ollama.exe"]));
    let launched = match (app, cli) {
        (Some(app), _) => spawn_hidden(&app, &[]),
        (None, Some(cli)) => spawn_hidden(&cli, &["serve"]),
        (None, None) => return RuntimeStart { state: "missing", detail: None },
    };
    if let Err(e) = launched {
        return RuntimeStart { state: "failed", detail: Some(format!("Windows couldn't start it ({e}).")) };
    }
    if wait_up(&tags).await {
        // A server that has just come up can list no models for a moment
        // while it reads them from disk; wait a little for them.
        let until = std::time::Instant::now() + Duration::from_secs(5);
        while std::time::Instant::now() < until && !lists_models(&tags).await {
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
        RuntimeStart { state: "started", detail: None }
    } else {
        RuntimeStart { state: "failed", detail: Some("It was started but didn't answer within 15 seconds.".into()) }
    }
}

async fn start_lmstudio() -> RuntimeStart {
    let models = format!("{LMSTUDIO}/v1/models");
    if answers(&models).await {
        return RuntimeStart { state: "running", detail: None };
    }
    // `lms`, LM Studio's command line, starts its server without the window.
    let lms = on_path(&["lms.exe", "lms"])
        .or_else(|| env_path("USERPROFILE", &[".lmstudio", "bin", "lms.exe"]))
        .or_else(|| env_path("USERPROFILE", &[".cache", "lm-studio", "bin", "lms.exe"]));
    let app = env_path("LOCALAPPDATA", &["Programs", "LM Studio", "LM Studio.exe"])
        .or_else(|| env_path("LOCALAPPDATA", &["Programs", "lm-studio", "LM Studio.exe"]));
    let Some(lms) = lms else {
        return match app {
            None => RuntimeStart { state: "missing", detail: None },
            Some(_) => RuntimeStart {
                state: "failed",
                detail: Some("LM Studio is installed, but its command line (lms) isn't set up, so Serica can't start its server. Open LM Studio and turn on its local server.".into()),
            },
        };
    };
    if let Err(e) = spawn_hidden(&lms, &["server", "start"]) {
        return RuntimeStart { state: "failed", detail: Some(format!("Windows couldn't start it ({e}).")) };
    }
    if wait_up(&models).await {
        RuntimeStart { state: "started", detail: None }
    } else {
        RuntimeStart { state: "failed", detail: Some("Its server was asked to start but didn't answer within 15 seconds.".into()) }
    }
}

/// Starts Ollama and LM Studio when they are installed and not running.
#[tauri::command]
pub async fn local_ai_start() -> LocalStart {
    let _one = STARTING.lock().await;
    let (ollama, lmstudio) = tokio::join!(start_ollama(), start_lmstudio());
    LocalStart { ollama, lmstudio }
}

/// What one streamed line adds, for each runtime's format. `Err` is an
/// error the runtime reported; `Ok(None)` a line with nothing to show.
fn parse_line(runtime: &str, line: &str) -> Result<(Option<String>, bool), String> {
    let line = line.trim();
    if line.is_empty() {
        return Ok((None, false));
    }
    if runtime == "lmstudio" {
        let Some(data) = line.strip_prefix("data:") else { return Ok((None, false)) };
        let data = data.trim();
        if data == "[DONE]" {
            return Ok((None, true));
        }
        let v: serde_json::Value = serde_json::from_str(data).map_err(|_| String::new())?;
        if let Some(e) = v["error"]["message"].as_str().or_else(|| v["error"].as_str()) {
            return Err(e.to_string());
        }
        let delta = v["choices"][0]["delta"]["content"].as_str().map(str::to_string);
        let done = v["choices"][0]["finish_reason"].as_str().is_some();
        Ok((delta.filter(|d| !d.is_empty()), done))
    } else {
        let v: serde_json::Value = serde_json::from_str(line).map_err(|_| String::new())?;
        if let Some(e) = v["error"].as_str() {
            return Err(e.to_string());
        }
        let delta = v["message"]["content"].as_str().map(str::to_string);
        Ok((delta.filter(|d| !d.is_empty()), v["done"].as_bool() == Some(true)))
    }
}

/// Ollama reads only its default window (2,048 tokens on many models) and
/// drops the start of anything longer, which is where a shared page sits.
/// A long chat asks for a window that fits it, up to 16k tokens.
fn ollama_ctx(messages: &[ChatMessage]) -> Option<u32> {
    let chars: usize = messages.iter().map(|m| m.content.chars().count()).sum();
    let tokens = (chars / 3 + 1024) as u32;
    (tokens > 2048).then(|| tokens.div_ceil(1024).saturating_mul(1024).min(16_384))
}

async fn stream_reply(id: &str, runtime: &str, model: &str, messages: &[ChatMessage], stop: &AtomicBool, emit: &impl Fn(Chunk)) -> Result<(), String> {
    let c = client(None);
    let req = if runtime == "lmstudio" {
        c.post(format!("{LMSTUDIO}/v1/chat/completions")).json(&serde_json::json!({ "model": model, "messages": messages, "stream": true }))
    } else {
        let base = ollama_base(std::env::var("OLLAMA_HOST").ok().as_deref());
        let mut body = serde_json::json!({ "model": model, "messages": messages, "stream": true });
        if let Some(n) = ollama_ctx(messages) {
            body["options"] = serde_json::json!({ "num_ctx": n });
        }
        c.post(format!("{base}/api/chat")).json(&body)
    };
    let name = if runtime == "lmstudio" { "LM Studio" } else { "Ollama" };
    let mut resp = req.send().await.map_err(|_| format!("{name} isn’t answering. Is it still running?"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let msg = serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v["error"]["message"].as_str().or_else(|| v["error"].as_str()).map(str::to_string))
            .unwrap_or_else(|| format!("{name} answered {status}"));
        return Err(msg);
    }
    let mut buf = String::new();
    while let Some(bytes) = resp.chunk().await.map_err(|_| format!("{name} stopped answering."))? {
        if stop.load(Ordering::Relaxed) {
            return Ok(());
        }
        buf.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(nl) = buf.find('\n') {
            let line: String = buf.drain(..=nl).collect();
            match parse_line(runtime, &line) {
                Ok((delta, done)) => {
                    if delta.is_some() {
                        emit(Chunk { id, delta, done: false, error: None });
                    }
                    if done {
                        return Ok(());
                    }
                }
                Err(e) if !e.is_empty() => return Err(e),
                Err(_) => {}
            }
        }
    }
    if let Ok((delta, _)) = parse_line(runtime, &buf) {
        if delta.is_some() {
            emit(Chunk { id, delta, done: false, error: None });
        }
    }
    Ok(())
}

/// Starts a reply; its text arrives as `serica:local-ai` events with this id.
#[tauri::command]
pub fn local_ai_chat(id: String, runtime: String, model: String, messages: Vec<ChatMessage>, app: tauri::State<'_, crate::app::Shared>) {
    let stop = Arc::new(AtomicBool::new(false));
    RUNNING.lock().insert(id.clone(), stop.clone());
    let handle = app.handle.clone();
    tauri::async_runtime::spawn(async move {
        let emit = |c: Chunk| crate::app::ui_emit(&handle, EVENT, c);
        let result = stream_reply(&id, &runtime, &model, &messages, &stop, &emit).await;
        RUNNING.lock().remove(&id);
        emit(Chunk { id: &id, delta: None, done: true, error: result.err() });
    });
}

/// Stops a reply being written.
#[tauri::command]
pub fn local_ai_stop(id: String) {
    if let Some(flag) = RUNNING.lock().get(&id) {
        flag.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ollama_host_forms() {
        assert_eq!(ollama_base(None), "http://127.0.0.1:11434");
        assert_eq!(ollama_base(Some("0.0.0.0")), "http://127.0.0.1:11434");
        assert_eq!(ollama_base(Some("0.0.0.0:11500")), "http://127.0.0.1:11500");
        assert_eq!(ollama_base(Some(":9000")), "http://127.0.0.1:9000");
        assert_eq!(ollama_base(Some("http://192.168.1.5:11434/")), "http://192.168.1.5:11434");
        assert_eq!(ollama_base(Some("https://ollama.lan")), "https://ollama.lan:11434");
    }

    #[test]
    fn parses_both_stream_formats() {
        let m = |n: usize| vec![ChatMessage { role: "user".into(), content: "a".repeat(n) }];
        assert_eq!(ollama_ctx(&m(100)), None);
        assert_eq!(ollama_ctx(&m(24_000)), Some(9216));
        assert_eq!(ollama_ctx(&m(200_000)), Some(16_384));
        assert_eq!(parse_line("ollama", r#"{"message":{"role":"assistant","content":"Hi"},"done":false}"#), Ok((Some("Hi".into()), false)));
        assert_eq!(parse_line("ollama", r#"{"message":{"role":"assistant","content":""},"done":true}"#), Ok((None, true)));
        assert_eq!(parse_line("ollama", r#"{"error":"model 'x' not found"}"#), Err("model 'x' not found".into()));
        assert_eq!(parse_line("lmstudio", r#"data: {"choices":[{"delta":{"content":"Yo"}}]}"#), Ok((Some("Yo".into()), false)));
        assert_eq!(parse_line("lmstudio", "data: [DONE]"), Ok((None, true)));
        assert_eq!(parse_line("lmstudio", ": keep-alive"), Ok((None, false)));
        assert_eq!(parse_line("ollama", "   "), Ok((None, false)));
    }

    /// Talks to a real Ollama on this PC: `cargo test local_ai -- --ignored`.
    #[test]
    #[ignore]
    fn live_ollama() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        let scan = rt.block_on(local_ai_scan());
        assert!(scan.ollama, "Ollama isn't running");
        let model = scan.models.iter().find(|m| m.runtime == "ollama").expect("no Ollama model").name.clone();
        let out = Mutex::new(String::new());
        let stop = AtomicBool::new(false);
        let msgs = vec![ChatMessage { role: "user".into(), content: "Say hello in three words.".into() }];
        rt.block_on(stream_reply("t", "ollama", &model, &msgs, &stop, &|c: Chunk| {
            if let Some(d) = c.delta {
                out.lock().push_str(&d);
            }
        }))
        .unwrap();
        assert!(!out.lock().trim().is_empty());
        println!("{model}: {}", out.lock());
    }
}
