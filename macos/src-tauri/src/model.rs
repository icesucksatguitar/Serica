//! Core data model shared by persistence, IPC and the tab host.
//!
//! Every struct is serialized in camelCase to match the TypeScript types in
//! `src/types.ts`. All non-identity fields carry serde defaults so state written
//! by older builds (or imported from the Electron app) still loads instead of
//! silently falling back to a fresh profile.

use serde::{Deserialize, Serialize};

pub const NEW_TAB_URL: &str = "serica://newtab";
pub const DEFAULT_PROFILE_ID: &str = "default";

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

pub fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4().simple())
}

/// True for URLs rendered by the app itself instead of a web page.
pub fn is_internal_url(url: &str) -> bool {
    let u = url.trim().to_ascii_lowercase();
    u.is_empty()
        || u.starts_with("serica://")
        || u.starts_with("browser://")
        || u.starts_with("neutrino://")
        || u == "about:blank"
}

pub fn normalize_internal_url(url: &str) -> String {
    let u = url.trim().to_ascii_lowercase();
    if let Some(rest) = u.strip_prefix("browser://") {
        return format!("serica://{rest}");
    }
    u
}

pub fn internal_tab_title(url: &str) -> String {
    let norm = normalize_internal_url(url);
    if let Some(rest) = norm.strip_prefix("serica://settings").or_else(|| norm.strip_prefix("neutrino://settings")) {
        // serica://settings/<section>#<row>: the row is a deep link, not part of the title.
        let slug = rest.split('#').next().unwrap_or_default().trim_matches('/');
        if slug.is_empty() {
            return "Settings".to_string();
        }
        let label = match slug {
            "general" => "General",
            "appearance" => "Appearance",
            "tabs" => "Sidebar & Tabs",
            "privacy" => "Privacy & Shields",
            "ai" => "AI",
            "media" => "Media",
            "extensions" => "Extensions",
            "performance" => "Performance",
            "shortcuts" => "Keyboard",
            "about" => "About",
            _ => return "Settings".to_string(),
        };
        return format!("Settings — {label}");
    }
    "New Tab".to_string()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Section {
    Pinned,
    #[default]
    Today,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Space {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default = "default_space_icon")]
    pub icon: String,
    #[serde(default = "default_space_color")]
    pub color: String,
    #[serde(default)]
    pub profile_id: Option<String>,
    #[serde(default)]
    pub order: Option<i32>,
}

fn default_space_icon() -> String {
    "Sparkles".into()
}
fn default_space_color() -> String {
    "#8B5CF6".into()
}

fn default_new_tab_url() -> String {
    NEW_TAB_URL.into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TabState {
    pub id: String,
    pub space_id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default = "default_new_tab_url")]
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub favicon: Option<String>,
    #[serde(default)]
    pub is_loading: bool,
    #[serde(default)]
    pub can_go_back: bool,
    #[serde(default)]
    pub can_go_forward: bool,
    #[serde(default)]
    pub is_pinned: bool,
    #[serde(default)]
    pub is_sleeping: bool,
    #[serde(default)]
    pub has_active_media: bool,
    #[serde(default)]
    pub blocked_count: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zoom_factor: Option<f64>,
    /// Sidebar section; `is_pinned` always mirrors `section == Pinned`.
    #[serde(default)]
    pub section: Option<Section>,
    /// Closed pinned tab: the entry stays in the sidebar but no page is loaded.
    #[serde(default)]
    pub unloaded: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_active_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    /// A private tab: an InPrivate page that keeps no history, cookies, site
    /// data or cache once closed, and is never saved, slept, archived,
    /// pinned or reopened.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub private: bool,
}

impl TabState {
    pub fn new(space_id: &str, url: Option<String>) -> Self {
        let url = url
            .map(|u| u.trim().to_string())
            .filter(|u| !u.is_empty())
            .unwrap_or_else(default_new_tab_url);
        let title = if is_internal_url(&url) { internal_tab_title(&url) } else { url.clone() };
        Self {
            id: new_id("tab"),
            space_id: space_id.to_string(),
            title,
            url,
            favicon: None,
            is_loading: false,
            can_go_back: false,
            can_go_forward: false,
            is_pinned: false,
            is_sleeping: false,
            has_active_media: false,
            blocked_count: 0,
            zoom_factor: Some(1.0),
            section: Some(Section::Today),
            unloaded: false,
            last_active_at: Some(now_ms()),
            folder_id: None,
            private: false,
        }
    }

    pub fn section(&self) -> Section {
        self.section.unwrap_or(if self.is_pinned { Section::Pinned } else { Section::Today })
    }

    pub fn set_section(&mut self, section: Section) {
        self.section = Some(section);
        self.is_pinned = section == Section::Pinned;
        if section != Section::Pinned {
            self.folder_id = None;
        }
    }

    /// True when this tab should have a live web page (a native webview).
    pub fn wants_webview(&self) -> bool {
        !self.is_sleeping && !self.unloaded && !is_internal_url(&self.url)
    }

    /// Clears runtime-only flags. Called on load so a crash mid-load does not
    /// leave spinners or stale history buttons around after restart.
    pub fn reset_runtime(&mut self) {
        self.is_loading = false;
        self.can_go_back = false;
        self.can_go_forward = false;
        self.has_active_media = false;
        self.blocked_count = 0;
        let s = self.section();
        self.set_section(s);
        if self.title.is_empty() {
            self.title = if is_internal_url(&self.url) { internal_tab_title(&self.url) } else { self.url.clone() };
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteEntry {
    pub id: String,
    pub profile_id: String,
    pub url: String,
    #[serde(default)]
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub favicon: Option<String>,
    #[serde(default)]
    pub order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRecord {
    pub id: String,
    pub space_id: String,
    pub name: String,
    #[serde(default)]
    pub order: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collapsed: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedTab {
    pub id: String,
    pub profile_id: String,
    pub space_id: String,
    pub url: String,
    #[serde(default)]
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub favicon: Option<String>,
    pub archived_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ShieldStats {
    #[serde(default)]
    pub total_blocked: i64,
    #[serde(default)]
    pub ads_blocked: i64,
    #[serde(default)]
    pub trackers_blocked: i64,
    #[serde(default)]
    pub analytics_blocked: i64,
    #[serde(default)]
    pub fingerprinters_blocked: i64,
    #[serde(default)]
    pub data_saved_kb: i64,
    /// Blocks per local day (`YYYY-MM-DD`), the last 8 days, for "this week".
    #[serde(default)]
    pub blocked_by_day: std::collections::BTreeMap<String, i64>,
}

impl ShieldStats {
    pub fn count_day(&mut self, day: String) {
        *self.blocked_by_day.entry(day).or_insert(0) += 1;
        while self.blocked_by_day.len() > 8 {
            self.blocked_by_day.pop_first();
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockedTrackerItem {
    pub url: String,
    pub domain: String,
    pub category: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
    pub timestamp: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tab_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceStats {
    pub memory_saved_mb: f64,
    pub sleeping_count: usize,
}

/// Two tabs shown side by side (split view): `left` and `right` share the
/// page area, `ratio` is the left pane's share of its width.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Split {
    pub left: String,
    pub right: String,
    #[serde(default = "half")]
    pub ratio: f64,
}

fn half() -> f64 {
    0.5
}

impl Split {
    pub fn has(&self, id: &str) -> bool {
        self.left == id || self.right == id
    }
    pub fn partner(&self, id: &str) -> Option<&str> {
        if self.left == id {
            Some(&self.right)
        } else if self.right == id {
            Some(&self.left)
        } else {
            None
        }
    }
}

/// Snapshot sent to the UI on every `serica:state-update`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAppState {
    pub spaces: Vec<Space>,
    pub active_space_id: String,
    pub tabs: Vec<TabState>,
    pub active_tab_id: Option<String>,
    pub shield_stats: ShieldStats,
    pub resource_stats: ResourceStats,
    pub profiles: Vec<Profile>,
    pub active_profile_id: String,
    pub favorites: Vec<FavoriteEntry>,
    pub folders: Vec<FolderRecord>,
    pub splits: Vec<Split>,
    /// Up to 6 most recently closed tabs (newest first), for quick reopen on the new tab bar.
    pub closed_tabs: Vec<TabState>,
    /// Tabs shown in windows of their own (see `Store::detached`).
    pub detached_tabs: Vec<String>,
}

#[cfg(test)]
mod shield_day_tests {
    use super::ShieldStats;

    #[test]
    fn keeps_last_eight_days() {
        let mut s: ShieldStats = serde_json::from_str(r#"{"totalBlocked":5}"#).unwrap();
        assert!(s.blocked_by_day.is_empty(), "old saved stats load with no days");
        for d in 1..=10 {
            s.count_day(format!("2026-12-{d:02}"));
        }
        s.count_day("2026-12-10".into());
        assert_eq!(s.blocked_by_day.len(), 8);
        assert!(!s.blocked_by_day.contains_key("2026-12-02"));
        assert_eq!(s.blocked_by_day["2026-12-10"], 2);
    }
}
