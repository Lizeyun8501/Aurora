//! 系统设置（System Settings）
//!
//! 实现设置分层存储（system → user → workspace）、主题系统、快捷键配置。
//!
//! # 简化说明
//! - 设置存储用内存 `HashMap` 模拟 SQLite，不真正落盘。
//! - 主题系统输出 CSS 变量形式的设计令牌（design tokens）。
//! - 快捷键冲突检测基于「平台 + 键位」精确匹配。

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tracing::{debug, warn};

/// 分层设置映射： (layer, workspace_id) → LayerSettings。
type LayerMap = HashMap<(SettingsLayer, Option<String>), LayerSettings>;
/// 迁移函数：接收 SettingsStore 引用执行迁移。
type MigrationFn = Box<dyn Fn(&SettingsStore)>;

// ============================================================================
// SubTask 3.6.1: 设置分层存储
// ============================================================================

/// 设置层级
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum SettingsLayer {
    /// 系统级（默认值）
    System,
    /// 用户级（跨工作区）
    User,
    /// 工作区级（特定 workspace）
    Workspace,
}

impl SettingsLayer {
    /// 优先级数值（越大优先级越高）
    pub fn priority(&self) -> u8 {
        match self {
            SettingsLayer::System => 1,
            SettingsLayer::User => 2,
            SettingsLayer::Workspace => 3,
        }
    }
}

/// 设置版本（用于迁移）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingsVersion {
    pub schema_version: u32,
    pub migrated_at: chrono::DateTime<chrono::Utc>,
    pub migrations_applied: Vec<String>,
}

impl Default for SettingsVersion {
    fn default() -> Self {
        Self {
            schema_version: 1,
            migrated_at: chrono::Utc::now(),
            migrations_applied: Vec::new(),
        }
    }
}

/// 一层设置数据
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayerSettings {
    pub layer: SettingsLayer,
    /// workspace_id（仅 Workspace 层有意义）
    pub workspace_id: Option<String>,
    pub values: HashMap<String, serde_json::Value>,
}

impl LayerSettings {
    pub fn new(layer: SettingsLayer) -> Self {
        Self {
            layer,
            workspace_id: None,
            values: HashMap::new(),
        }
    }

    pub fn for_workspace(workspace_id: impl Into<String>) -> Self {
        Self {
            layer: SettingsLayer::Workspace,
            workspace_id: Some(workspace_id.into()),
            values: HashMap::new(),
        }
    }
}

/// 设置存储（分层 + 合并 + 版本迁移）
pub struct SettingsStore {
    /// (layer, workspace_id) → LayerSettings
    layers: Arc<RwLock<LayerMap>>,
    version: Arc<RwLock<SettingsVersion>>,
}

impl Default for SettingsStore {
    fn default() -> Self {
        Self::new()
    }
}

impl SettingsStore {
    pub fn new() -> Self {
        let mut layers = HashMap::new();
        // 系统层默认存在
        layers.insert(
            (SettingsLayer::System, None),
            LayerSettings::new(SettingsLayer::System),
        );
        Self {
            layers: Arc::new(RwLock::new(layers)),
            version: Arc::new(RwLock::new(SettingsVersion::default())),
        }
    }

    /// 写入某层的某个键
    pub fn set(
        &self,
        layer: SettingsLayer,
        workspace_id: Option<&str>,
        key: &str,
        value: serde_json::Value,
    ) {
        // 层键可达矩阵守卫（评估卡 12-27）: workspace_id 仅 Workspace 层有意义——
        // 带 ws 写非 Workspace 层会落进 get_effective 永不读的格（死区,见 fn 文档）。
        // debug 断言+warn 双保险;release 行为不变（现役写点全为非 Workspace+None——
        // 生产与测试零踩点,全仓 rg 实证）。
        if workspace_id.is_some() && layer != SettingsLayer::Workspace {
            tracing::warn!(
                ?layer,
                "settings: workspace_id 仅 Workspace 层有意义——该条目 get_effective 不可见（死区）"
            );
            debug_assert!(
                false,
                "SettingsStore::set/unset: workspace_id 仅 Workspace 层有意义（User/System 层恒 None）"
            );
        }
        let ws = workspace_id.map(|s| s.to_string());
        let mut layers = self.layers.write();
        let entry = layers
            .entry((layer, ws.clone()))
            .or_insert_with(|| LayerSettings {
                layer,
                workspace_id: ws,
                values: HashMap::new(),
            });
        entry.values.insert(key.to_string(), value);
        debug!(?layer, key, "setting updated");
    }

    /// 读取某层某键（不合并）
    pub fn get_layer_value(
        &self,
        layer: SettingsLayer,
        workspace_id: Option<&str>,
        key: &str,
    ) -> Option<serde_json::Value> {
        let ws = workspace_id.map(|s| s.to_string());
        self.layers
            .read()
            .get(&(layer, ws))
            .and_then(|l| l.values.get(key).cloned())
    }

    /// 合并读取：Workspace > User > System。
    ///
    /// **层键可达矩阵**——本函数只读三格（高→低）: `(Workspace, Some(ws))` /
    /// `(User, None)` / `(System, None)`。带 ws 传参仅多读 Workspace 格;
    /// `(User, Some(ws))`/`(System, Some(ws))`/`(Workspace, None)` 四格
    /// get_effective **永不读**（死区——仅 `get_layer_value` 可取;`set`/`unset`
    /// 对死区写点 debug 断言+warn 拦截）。
    pub fn get_effective(
        &self,
        workspace_id: Option<&str>,
        key: &str,
    ) -> Option<serde_json::Value> {
        let layers = self.layers.read();
        // 优先级从高到低
        if let Some(ws) = workspace_id {
            if let Some(l) = layers.get(&(SettingsLayer::Workspace, Some(ws.to_string()))) {
                if let Some(v) = l.values.get(key) {
                    return Some(v.clone());
                }
            }
        }
        if let Some(l) = layers.get(&(SettingsLayer::User, None)) {
            if let Some(v) = l.values.get(key) {
                return Some(v.clone());
            }
        }
        if let Some(l) = layers.get(&(SettingsLayer::System, None)) {
            if let Some(v) = l.values.get(key) {
                return Some(v.clone());
            }
        }
        None
    }

    /// 合并读取整层（所有键）
    pub fn get_effective_all(
        &self,
        workspace_id: Option<&str>,
    ) -> HashMap<String, serde_json::Value> {
        let layers = self.layers.read();
        let mut merged: HashMap<String, serde_json::Value> = HashMap::new();
        // 从低到高合并
        if let Some(l) = layers.get(&(SettingsLayer::System, None)) {
            for (k, v) in &l.values {
                merged.insert(k.clone(), v.clone());
            }
        }
        if let Some(l) = layers.get(&(SettingsLayer::User, None)) {
            for (k, v) in &l.values {
                merged.insert(k.clone(), v.clone());
            }
        }
        if let Some(ws) = workspace_id {
            if let Some(l) = layers.get(&(SettingsLayer::Workspace, Some(ws.to_string()))) {
                for (k, v) in &l.values {
                    merged.insert(k.clone(), v.clone());
                }
            }
        }
        merged
    }

    /// 删除某层某键
    pub fn unset(&self, layer: SettingsLayer, workspace_id: Option<&str>, key: &str) -> bool {
        // 层键可达矩阵守卫（评估卡 12-27）: workspace_id 仅 Workspace 层有意义——
        // 带 ws 写非 Workspace 层会落进 get_effective 永不读的格（死区,见 fn 文档）。
        // debug 断言+warn 双保险;release 行为不变（现役写点全为非 Workspace+None——
        // 生产与测试零踩点,全仓 rg 实证）。
        if workspace_id.is_some() && layer != SettingsLayer::Workspace {
            tracing::warn!(
                ?layer,
                "settings: workspace_id 仅 Workspace 层有意义——该条目 get_effective 不可见（死区）"
            );
            debug_assert!(
                false,
                "SettingsStore::set/unset: workspace_id 仅 Workspace 层有意义（User/System 层恒 None）"
            );
        }
        let ws = workspace_id.map(|s| s.to_string());
        let mut layers = self.layers.write();
        if let Some(l) = layers.get_mut(&(layer, ws)) {
            l.values.remove(key).is_some()
        } else {
            false
        }
    }

    /// 迁移：应用一组迁移函数（按顺序执行，记录已应用）
    pub fn migrate(&self, migrations: Vec<(String, MigrationFn)>) {
        let mut version = self.version.write();
        for (name, f) in migrations {
            if version.migrations_applied.contains(&name) {
                warn!(migration = %name, "already applied, skipping");
                continue;
            }
            drop(version); // 释放锁以允许迁移函数访问 store
            f(self);
            version = self.version.write();
            version.migrations_applied.push(name.clone());
            version.schema_version += 1;
            version.migrated_at = chrono::Utc::now();
            debug!(migration = %name, "applied");
        }
    }

    pub fn version(&self) -> SettingsVersion {
        self.version.read().clone()
    }
}

// ============================================================================
// SubTask 3.6.2: 主题系统
// ============================================================================

/// 主题模式
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum ThemeMode {
    Light,
    Dark,
    Sepia,
    HighContrast,
    /// 跟随系统
    Auto,
}

/// 主题定义
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Theme {
    pub name: String,
    pub mode: ThemeMode,
    pub tokens: DesignTokens,
}

impl Default for Theme {
    fn default() -> Self {
        Self::light()
    }
}

impl Theme {
    pub fn light() -> Self {
        Self {
            name: "Light".to_string(),
            mode: ThemeMode::Light,
            tokens: DesignTokens::light(),
        }
    }

    pub fn dark() -> Self {
        Self {
            name: "Dark".to_string(),
            mode: ThemeMode::Dark,
            tokens: DesignTokens::dark(),
        }
    }

    pub fn sepia() -> Self {
        Self {
            name: "Sepia".to_string(),
            mode: ThemeMode::Sepia,
            tokens: DesignTokens::sepia(),
        }
    }

    pub fn high_contrast() -> Self {
        Self {
            name: "HighContrast".to_string(),
            mode: ThemeMode::HighContrast,
            tokens: DesignTokens::high_contrast(),
        }
    }
}

/// 设计令牌（CSS 变量形式）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesignTokens {
    pub bg_primary: String,
    pub bg_secondary: String,
    pub text_primary: String,
    pub text_secondary: String,
    pub accent: String,
    pub border: String,
    pub font_size_base: String,
}

impl DesignTokens {
    pub fn light() -> Self {
        Self {
            bg_primary: "#ffffff".into(),
            bg_secondary: "#f5f5f5".into(),
            text_primary: "#1a1a1a".into(),
            text_secondary: "#666666".into(),
            accent: "#0066cc".into(),
            border: "#e0e0e0".into(),
            font_size_base: "16px".into(),
        }
    }

    pub fn dark() -> Self {
        Self {
            bg_primary: "#1a1a1a".into(),
            bg_secondary: "#2a2a2a".into(),
            text_primary: "#f5f5f5".into(),
            text_secondary: "#a0a0a0".into(),
            accent: "#4d9fff".into(),
            border: "#3a3a3a".into(),
            font_size_base: "16px".into(),
        }
    }

    pub fn sepia() -> Self {
        Self {
            bg_primary: "#f4ecd8".into(),
            bg_secondary: "#e8dec5".into(),
            text_primary: "#5b4636".into(),
            text_secondary: "#8a7a66".into(),
            accent: "#9c6b3f".into(),
            border: "#d4c4a8".into(),
            font_size_base: "16px".into(),
        }
    }

    pub fn high_contrast() -> Self {
        Self {
            bg_primary: "#000000".into(),
            bg_secondary: "#1a1a1a".into(),
            text_primary: "#ffffff".into(),
            text_secondary: "#ffff00".into(),
            accent: "#ffff00".into(),
            border: "#ffffff".into(),
            font_size_base: "18px".into(),
        }
    }

    /// 合并：以 self 为基底，用 override 中非空字段覆盖
    pub fn merge(&self, override_tokens: &DesignTokens) -> DesignTokens {
        DesignTokens {
            bg_primary: if override_tokens.bg_primary.is_empty() {
                self.bg_primary.clone()
            } else {
                override_tokens.bg_primary.clone()
            },
            bg_secondary: if override_tokens.bg_secondary.is_empty() {
                self.bg_secondary.clone()
            } else {
                override_tokens.bg_secondary.clone()
            },
            text_primary: if override_tokens.text_primary.is_empty() {
                self.text_primary.clone()
            } else {
                override_tokens.text_primary.clone()
            },
            text_secondary: if override_tokens.text_secondary.is_empty() {
                self.text_secondary.clone()
            } else {
                override_tokens.text_secondary.clone()
            },
            accent: if override_tokens.accent.is_empty() {
                self.accent.clone()
            } else {
                override_tokens.accent.clone()
            },
            border: if override_tokens.border.is_empty() {
                self.border.clone()
            } else {
                override_tokens.border.clone()
            },
            font_size_base: if override_tokens.font_size_base.is_empty() {
                self.font_size_base.clone()
            } else {
                override_tokens.font_size_base.clone()
            },
        }
    }

    /// 序列化为 CSS 变量字符串
    pub fn to_css_variables(&self) -> String {
        format!(
            ":root {{\n  --bg-primary: {};\n  --bg-secondary: {};\n  --text-primary: {};\n  --text-secondary: {};\n  --accent: {};\n  --border: {};\n  --font-size-base: {};\n}}",
            self.bg_primary,
            self.bg_secondary,
            self.text_primary,
            self.text_secondary,
            self.accent,
            self.border,
            self.font_size_base
        )
    }
}

/// 主题管理器
pub struct ThemeManager {
    current: Arc<RwLock<Theme>>,
    /// 用户自定义令牌覆盖
    overrides: Arc<RwLock<DesignTokens>>,
}

impl Default for ThemeManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ThemeManager {
    pub fn new() -> Self {
        Self {
            current: Arc::new(RwLock::new(Theme::light())),
            overrides: Arc::new(RwLock::new(DesignTokens {
                bg_primary: String::new(),
                bg_secondary: String::new(),
                text_primary: String::new(),
                text_secondary: String::new(),
                accent: String::new(),
                border: String::new(),
                font_size_base: String::new(),
            })),
        }
    }

    pub fn set_mode(&self, mode: ThemeMode) {
        let theme = match mode {
            ThemeMode::Light => Theme::light(),
            ThemeMode::Dark => Theme::dark(),
            ThemeMode::Sepia => Theme::sepia(),
            ThemeMode::HighContrast => Theme::high_contrast(),
            ThemeMode::Auto => Theme::light(), // 简化：Auto 默认 Light
        };
        *self.current.write() = theme;
    }

    pub fn set_override(&self, tokens: DesignTokens) {
        *self.overrides.write() = tokens;
    }

    /// 获取当前主题（应用 override 后的合并结果）
    pub fn current_theme(&self) -> Theme {
        let cur = self.current.read().clone();
        let ov = self.overrides.read().clone();
        Theme {
            name: cur.name,
            mode: cur.mode,
            tokens: cur.tokens.merge(&ov),
        }
    }

    pub fn css_variables(&self) -> String {
        self.current_theme().tokens.to_css_variables()
    }
}

// ============================================================================
// SubTask 3.6.3: 快捷键配置
// ============================================================================

/// 平台
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum Platform {
    Mac,
    Windows,
    Linux,
}

impl Platform {
    /// 返回该平台的修饰键显示名（Mac 显示 ⌘，其他显示 Ctrl）
    pub fn primary_modifier(&self) -> &'static str {
        match self {
            Platform::Mac => "Cmd",
            Platform::Windows | Platform::Linux => "Ctrl",
        }
    }
}

/// 快捷键作用域
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum ShortcutScope {
    /// 全局快捷键
    Global,
    /// 编辑器快捷键
    Editor,
}

/// 快捷键绑定
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct ShortcutBinding {
    pub scope: ShortcutScope,
    /// 修饰键列表（如 ["Ctrl", "Shift"]）
    pub modifiers: Vec<String>,
    /// 主键（如 "K", "Enter"）
    pub key: String,
}

impl ShortcutBinding {
    pub fn new(scope: ShortcutScope, key: impl Into<String>, modifiers: Vec<String>) -> Self {
        Self {
            scope,
            modifiers,
            key: key.into(),
        }
    }

    /// 平台适配：Mac 上 Ctrl → Cmd
    pub fn for_platform(&self, platform: Platform) -> Self {
        let modifiers = self
            .modifiers
            .iter()
            .map(|m| {
                if platform == Platform::Mac && m == "Ctrl" {
                    "Cmd".to_string()
                } else if platform != Platform::Mac && m == "Cmd" {
                    "Ctrl".to_string()
                } else {
                    m.clone()
                }
            })
            .collect();
        Self {
            scope: self.scope,
            modifiers,
            key: self.key.clone(),
        }
    }

    /// 规范化键签名（用于冲突检测）
    pub fn signature(&self) -> String {
        let mut mods = self.modifiers.clone();
        mods.sort();
        format!(
            "{:?}|{}|{}",
            self.scope,
            mods.join("+"),
            self.key.to_lowercase()
        )
    }
}

/// 快捷键定义
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Shortcut {
    pub id: String,
    pub name: String,
    pub description: String,
    pub binding: ShortcutBinding,
    pub platform: Platform,
}

/// 冲突检测结果
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShortcutConflict {
    pub signature: String,
    pub shortcuts: Vec<String>,
}

/// 快捷键管理器
pub struct ShortcutManager {
    shortcuts: Arc<RwLock<Vec<Shortcut>>>,
}

impl Default for ShortcutManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ShortcutManager {
    pub fn new() -> Self {
        Self {
            shortcuts: Arc::new(RwLock::new(Vec::new())),
        }
    }

    pub fn register(&self, shortcut: Shortcut) {
        self.shortcuts.write().push(shortcut);
    }

    pub fn list(&self) -> Vec<Shortcut> {
        self.shortcuts.read().clone()
    }

    pub fn find(&self, id: &str) -> Option<Shortcut> {
        self.shortcuts.read().iter().find(|s| s.id == id).cloned()
    }

    pub fn update_binding(&self, id: &str, binding: ShortcutBinding) -> bool {
        let mut shortcuts = self.shortcuts.write();
        if let Some(s) = shortcuts.iter_mut().find(|s| s.id == id) {
            s.binding = binding;
            true
        } else {
            false
        }
    }

    /// 检测所有冲突（同平台 + 同签名）
    pub fn detect_conflicts(&self) -> Vec<ShortcutConflict> {
        let shortcuts = self.shortcuts.read();
        let mut by_sig: HashMap<(Platform, String), Vec<String>> = HashMap::new();
        for s in shortcuts.iter() {
            by_sig
                .entry((s.platform, s.binding.signature()))
                .or_default()
                .push(s.id.clone());
        }
        by_sig
            .into_iter()
            .filter(|(_, ids)| ids.len() > 1)
            .map(|((_, sig), ids)| ShortcutConflict {
                signature: sig,
                shortcuts: ids,
            })
            .collect()
    }

    /// 获取某平台下的快捷键列表（应用平台适配）
    pub fn for_platform(&self, platform: Platform) -> Vec<Shortcut> {
        self.shortcuts
            .read()
            .iter()
            .filter(|s| s.platform == platform)
            .map(|s| {
                let mut copy = s.clone();
                copy.binding = copy.binding.for_platform(platform);
                copy
            })
            .collect()
    }
}

// ============================================================================
// 顶层系统设置
// ============================================================================

/// AI 推理设置（V19 §7.2 功能依赖懒加载 + §13.1 混合推理架构）
///
/// 本地 Ollama 作为 LocalFirst 默认，本地不可用时降级到云端 OpenAI 兼容 API。
/// `cloud_*` 字段任一缺失则不启用云端 Provider（仅本地）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AISettings {
    /// 本地 Ollama HTTP 基地址（默认 `http://localhost:11434`）。
    pub ollama_base_url: String,
    /// 本地 Ollama 模型名（首次使用前需 `ollama pull <model>`）。
    pub ollama_model: String,
    /// 云端 OpenAI 兼容 API 基地址（如 `https://api.openai.com/v1`）。缺省则不启用云端。
    pub cloud_base_url: Option<String>,
    /// 云端 API Key（Bearer）。缺省则不启用云端。
    pub cloud_api_key: Option<String>,
    /// 云端模型名（如 `gpt-4o-mini`）。缺省则不启用云端。
    pub cloud_model: Option<String>,
    /// 推理策略：LocalFirst / CloudOnly / Auto（复用 `ai_system::InferenceStrategy`）。
    #[serde(default = "default_inference_strategy")]
    pub strategy: crate::l3_domain::ai_system::InferenceStrategy,
}

fn default_inference_strategy() -> crate::l3_domain::ai_system::InferenceStrategy {
    crate::l3_domain::ai_system::InferenceStrategy::LocalFirst
}

impl Default for AISettings {
    fn default() -> Self {
        Self {
            ollama_base_url: "http://localhost:11434".into(),
            ollama_model: "llama3.2".into(),
            cloud_base_url: None,
            cloud_api_key: None,
            cloud_model: None,
            strategy: crate::l3_domain::ai_system::InferenceStrategy::LocalFirst,
        }
    }
}

impl AISettings {
    /// V30-#1 段②（TA 12-23 拍板——**一元门**）: `cloud_api_key` 已设即开。
    /// 旧三元组 AND（base_url ∧ key ∧ model）= 云 provider 永不建（base_url/model
    /// 无持久源→门恒 false——bootstrap 云分支死）;现缺省端点/模型由装配层解析
    /// （`OpenAiCompatProvider::DEFAULT_*`）,用户可改。
    pub fn cloud_configured(&self) -> bool {
        self.cloud_api_key.is_some()
    }

    // ----- SettingsStore 接通（V19 §16 / §7.2）---------------------------
    //
    // 键命名规约（前缀 `ai.`，扁平存在 `SettingsStore` 的 kv 里）：
    //   ai.ollama_base_url : String              — 空串视作缺省
    //   ai.ollama_model    : String              — 空串视作缺省
    //   ai.cloud_base_url  : String              — 空串视作 None
    //   ai.cloud_api_key   : String              — 空串视作 None（历史明文槽位——
    //     仅只读兼容: DK-37 起 sealed 键 `ai.cloud_api_key.sealed` 接管写入，
    //     S-03 起 OS keychain 形可用——见下方 secret store 语义段）
    //   ai.cloud_model     : String              — 空串视作 None
    //   ai.strategy        : String serde 名     — InferenceStrategy 的
    //     snake_case 名（local_first / cloud_only / auto）
    //
    // 失败哲学：任一字段类型/解析失败 → `warn!` 并保留默认；不 panic。
    // 坏配置降级到 Default 而非硬崩，与 V19 §lower-grade 一致。

    /// 从 `SettingsStore` 合并读取（Workspace > User > System），缺省回 `Default`。
    pub fn load_from(store: &SettingsStore, workspace_id: Option<&str>) -> Self {
        let mut out = AISettings::default();

        if let Some(serde_json::Value::String(s)) =
            store.get_effective(workspace_id, "ai.ollama_base_url")
        {
            if !s.is_empty() {
                out.ollama_base_url = s;
            }
        };
        if let Some(serde_json::Value::String(s)) =
            store.get_effective(workspace_id, "ai.ollama_model")
        {
            if !s.is_empty() {
                out.ollama_model = s;
            }
        };
        out.cloud_base_url = load_opt_string(store, workspace_id, "ai.cloud_base_url");
        out.cloud_api_key = load_opt_string(store, workspace_id, "ai.cloud_api_key");
        out.cloud_model = load_opt_string(store, workspace_id, "ai.cloud_model");

        if let Some(raw) = store.get_effective(workspace_id, "ai.strategy") {
            match serde_json::from_value::<crate::l3_domain::ai_system::InferenceStrategy>(raw) {
                Ok(s) => out.strategy = s,
                Err(e) => warn!(
                    field = "ai.strategy",
                    error = %e,
                    "bad ai.strategy value; keeping default"
                ),
            }
        }
        out
    }

    /// 把当前 AI 设置写回 `SettingsStore` 的指定层。
    ///
    /// `Option<String>` = `None` 时**跳过**该键（不写成空串），避免后续 `load_from`
    /// 把「已设置但空」读回成 None 的语义模糊。
    pub fn save_to(&self, store: &SettingsStore, layer: SettingsLayer, workspace_id: Option<&str>) {
        store.set(
            layer,
            workspace_id,
            "ai.ollama_base_url",
            serde_json::Value::String(self.ollama_base_url.clone()),
        );
        store.set(
            layer,
            workspace_id,
            "ai.ollama_model",
            serde_json::Value::String(self.ollama_model.clone()),
        );
        if let Some(ref v) = self.cloud_base_url {
            store.set(
                layer,
                workspace_id,
                "ai.cloud_base_url",
                serde_json::Value::String(v.clone()),
            );
        }
        // DK-37：cloud_api_key 不再经 save_to 写明文——走 save_secret_to（sealed）。
        // 历史明文键仅只读兼容（load_from），写入通道已全部收敛到 sealed 语义。
        if let Some(ref v) = self.cloud_model {
            store.set(
                layer,
                workspace_id,
                "ai.cloud_model",
                serde_json::Value::String(v.clone()),
            );
        }
        match serde_json::to_value(&self.strategy) {
            Ok(v) => store.set(layer, workspace_id, "ai.strategy", v),
            Err(e) => warn!(error = %e, "ai.strategy serialize failed; skipping write"),
        }
    }
}

/// Helper: 读取 `Option<String>` 字段；空串 / 非 String 类型都视作 `None`。
/// 写成自由函数而非 `AISettings` 方法，避免 `&self` 借用与 `store.get_effective` 冲突。
fn load_opt_string(store: &SettingsStore, workspace_id: Option<&str>, key: &str) -> Option<String> {
    match store.get_effective(workspace_id, key) {
        Some(serde_json::Value::String(s)) if !s.is_empty() => Some(s),
        // 其它类型（数字、对象、空串）：保留默认 None，不 panic。
        _ => None,
    }
}

// ----- DK-37：API key secret store 语义（sealed 落库，明文通道退役）----------------
//
// 历史背景：`ai.cloud_api_key` 曾以明文扁平存 SettingsStore（过渡态 TODO）。
// DK-37 起规约：
//   `ai.cloud_api_key.sealed`    : String — sealer 加密后的 base64（当前实现 =
//                                vault DEK AES-GCM 密文的 base64，见 aurora-security
//                                的 `VaultSecretSealer`）
//   `ai.cloud_api_key.seal_alg`  : String — 算法标记，双形并存按值路由:
//                                "dek-v1"（vault DEK AES-GCM——降级锚点+迁移源）
//                                / "keychain-v1"（S-03: OS keychain——数据目录
//                                泄露不可解,见 aurora-security 的 `RoutedSecretSealer`）。
//                                `load_secret_from` 惰性迁移: 存储 alg ≠ 当前写径
//                                alg → 重 seal 就地改写（迁移幂等）。
// 明文键 `ai.cloud_api_key` 仅作**只读兼容**（历史数据自迁移由 `save_secret_to`
// 与 S-03 `load_secret_from` 完成：写 sealed + 明文键覆盖为空串），新写入一律 sealed。

/// secret 密封器 seam（core 不依赖具体密码学实现——bootstrap 注入 vault 实现）。
pub trait SecretSealer: Send + Sync {
    /// 加密明文（输出可直接 base64 落库）。
    fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>, String>;
    /// 解密封文（认证失败/格式错误 → Err，调用方降级 warn）。
    fn unseal(&self, sealed: &[u8]) -> Result<Vec<u8>, String>;
    /// 当前写径算法标记（S-03：bootstrap 装配决定——vault 形 `dek-v1`（默认，
    /// 既有实现零改）/ keychain 形 `keychain-v1`）。`load_secret_from` 以
    /// 「存储 alg ≠ 本值」为惰性迁移触发器（迁移幂等: 二次 load 不再写）。
    fn seal_alg(&self) -> &str {
        SEAL_ALG_DEK_V1
    }
    /// V29-#1 1c: 密文对应的外部条目清除（S-03 遗漏——清 key 不清 keychain 条目）。
    /// 默认 no-op（vault 形: 密文自足,无外部条目）;keychain 形实现按引用 blob 删条目。
    /// `save_secret_to` 显式清空分支调用;Err 不阻断清空（本地 sealed 已清,残留
    /// 条目为钥匙串侧债——warn 可见）。
    fn purge(&self, sealed: &[u8]) -> Result<(), String> {
        let _ = sealed;
        Ok(())
    }
}

/// sealed 键名与算法标记常量（单测与 security 侧实现对齐用）。
pub const CLOUD_API_KEY_SEALED: &str = "ai.cloud_api_key.sealed";
pub const CLOUD_API_KEY_SEAL_ALG: &str = "ai.cloud_api_key.seal_alg";
pub const SEAL_ALG_DEK_V1: &str = "dek-v1";
/// S-03：OS keychain 密封形（数据目录泄露不可解——密钥不在目录内）。
pub const SEAL_ALG_KEYCHAIN_V1: &str = "keychain-v1";
/// 历史明文键（只读兼容，不再新写）。
pub const CLOUD_API_KEY_PLAIN_LEGACY: &str = "ai.cloud_api_key";

impl AISettings {
    /// DK-37：从 store 读取（sealed 优先，历史明文键只读兼容）并返回设置。
    ///
    /// 与 [`AISettings::load_from`] 的差异仅在 cloud_api_key 的来源：
    /// 1. sealed 键存在 → unseal 填充（损坏 → `warn!` 降级 None，不 panic）；
    /// 2. sealed 缺失但历史明文键存在 → 直接读明文（迁移窗口期兼容），
    ///    调用方应尽快走 [`AISettings::save_secret_to`] 完成自迁移。
    pub fn load_secret_from(
        store: &SettingsStore,
        workspace_id: Option<&str>,
        sealer: &dyn SecretSealer,
    ) -> Self {
        let mut out = Self::load_from(store, workspace_id);
        let stored_alg = match store.get_effective(workspace_id, CLOUD_API_KEY_SEAL_ALG) {
            Some(serde_json::Value::String(a)) => Some(a),
            _ => None,
        };
        match store.get_effective(workspace_id, CLOUD_API_KEY_SEALED) {
            Some(serde_json::Value::String(s)) if !s.is_empty() => {
                match base64_decode(s.as_str()).as_deref() {
                    Some(ct)
                        if matches!(
                            stored_alg.as_deref(),
                            Some(SEAL_ALG_DEK_V1) | Some(SEAL_ALG_KEYCHAIN_V1)
                        ) =>
                    {
                        match sealer.unseal(ct) {
                            Ok(pt) => match String::from_utf8(pt) {
                                Ok(k) if !k.is_empty() => {
                                    out.cloud_api_key = Some(k.clone());
                                    // S-03 惰性升级迁移：存储 alg ≠ 当前写径 alg →
                                    // 重 seal 写回当前形+alg 改写（dek-v1→keychain-v1
                                    // 零停机迁移;相等即无写——迁移幂等）。
                                    if stored_alg.as_deref() != Some(sealer.seal_alg()) {
                                        Self::migrate_secret_in_place(
                                            store,
                                            workspace_id,
                                            sealer,
                                            k.as_bytes(),
                                        );
                                    }
                                }
                                _ => warn!(
                                    field = CLOUD_API_KEY_SEALED,
                                    "sealed key decrypted to empty; treating as unset"
                                ),
                            },
                            Err(e) => {
                                warn!(field = CLOUD_API_KEY_SEALED, error = %e, "unseal failed; cloud_api_key degraded to None")
                            }
                        }
                    }
                    _ => warn!(
                        field = CLOUD_API_KEY_SEALED,
                        "unknown seal alg or malformed payload; cloud_api_key degraded to None"
                    ),
                }
            }
            _ => {
                // sealed 缺失：load_from 已兼容读历史明文键（迁移窗口）。
                // S-03：legacy 明文 → 直迁当前写径形（keychain 可用即 keychain 形，
                // 跳过 vault 中间态——方案书迁移链）+清明文 legacy 键。迁移失败
                // （keychain Err 等）保持明文读回值不动——绝不静默丢失。
                if let Some(k) = out.cloud_api_key.as_deref() {
                    if !k.is_empty() {
                        Self::migrate_secret_in_place(store, workspace_id, sealer, k.as_bytes());
                    }
                }
            }
        }
        out
    }

    /// S-03：sealed 键就地迁移写（当前 sealer 形+alg 改写+legacy 明文清除）。
    /// 写入层=sealed/legacy 键的现存层（逐层解析: Workspace>User>System——与
    /// get_effective 同序）;全无（首次 legacy 明文也在 User 层惯例）退 User 层。
    fn migrate_secret_in_place(
        store: &SettingsStore,
        workspace_id: Option<&str>,
        sealer: &dyn SecretSealer,
        plaintext: &[u8],
    ) {
        let layer = resolve_secret_origin_layer(store, workspace_id, CLOUD_API_KEY_SEALED)
            .or_else(|| {
                resolve_secret_origin_layer(store, workspace_id, CLOUD_API_KEY_PLAIN_LEGACY)
            })
            .unwrap_or(SettingsLayer::User);
        let Ok(ct) = sealer.seal(plaintext) else {
            warn!("S-03 secret migration seal failed; keeping current form (no data change)");
            return;
        };
        store.set(
            layer,
            workspace_id,
            CLOUD_API_KEY_SEALED,
            serde_json::Value::String(base64_encode(&ct)),
        );
        store.set(
            layer,
            workspace_id,
            CLOUD_API_KEY_SEAL_ALG,
            serde_json::Value::String(sealer.seal_alg().into()),
        );
        // legacy 明文键一律清除（迁移动作即清——语义与 save_secret_to 对齐）。
        if let Some(l) =
            resolve_secret_origin_layer(store, workspace_id, CLOUD_API_KEY_PLAIN_LEGACY)
        {
            store.set(
                l,
                workspace_id,
                CLOUD_API_KEY_PLAIN_LEGACY,
                serde_json::Value::String(String::new()),
            );
        }
    }

    /// DK-37：secret 键的 sealed 写入 + **历史明文键自迁移**（覆盖为空串 = 语义清除）。
    ///
    /// 只负责 cloud_api_key 一个字段；其余字段照常走 [`AISettings::save_to`]。
    pub fn save_secret_to(
        &self,
        store: &SettingsStore,
        layer: SettingsLayer,
        workspace_id: Option<&str>,
        sealer: &dyn SecretSealer,
    ) -> Result<(), String> {
        match self.cloud_api_key.as_deref() {
            Some(key) if !key.is_empty() => {
                let ct = sealer
                    .seal(key.as_bytes())
                    .map_err(|e| format!("seal cloud_api_key failed: {e}"))?;
                store.set(
                    layer,
                    workspace_id,
                    CLOUD_API_KEY_SEALED,
                    serde_json::Value::String(base64_encode(&ct)),
                );
                store.set(
                    layer,
                    workspace_id,
                    CLOUD_API_KEY_SEAL_ALG,
                    serde_json::Value::String(sealer.seal_alg().into()),
                );
            }
            _ => {
                // 显式清空：sealed 键写空串（load 语义 = 未设置）。
                // V29-#1 1c（S-03 遗漏）: 清 key 必清 keychain 条目——**有效** sealed
                // 为 keychain 形 → purge 引用条目（Err=warn 不阻断）;有效值所在层 ≠
                // 写入层（跨层清空）→ 该层 sealed 同清，防下层旧值「复活」。
                if let Some(origin) =
                    resolve_secret_origin_layer(store, workspace_id, CLOUD_API_KEY_SEALED)
                {
                    if let Some(ct) = sealed_blob_at_layer(store, workspace_id, origin) {
                        if let Err(e) = sealer.purge(&ct) {
                            warn!(error = %e, layer = ?origin, "purge sealed secret entry failed; local sealed value still cleared");
                        }
                    }
                    // 层键语义: 非 Workspace 层恒 `(Layer, None)`（get_effective 同形
                    // ——带 ws 写 User 层=不可见条目）。
                    if origin != layer {
                        let origin_ws = match origin {
                            SettingsLayer::Workspace => workspace_id,
                            _ => None,
                        };
                        store.set(
                            origin,
                            origin_ws,
                            CLOUD_API_KEY_SEALED,
                            serde_json::Value::String(String::new()),
                        );
                    }
                }
                store.set(
                    layer,
                    workspace_id,
                    CLOUD_API_KEY_SEALED,
                    serde_json::Value::String(String::new()),
                );
            }
        }
        // 历史明文键自迁移：无论何种分支，明文槽位一律清空（防残留）。
        store.set(
            layer,
            workspace_id,
            CLOUD_API_KEY_PLAIN_LEGACY,
            serde_json::Value::String(String::new()),
        );
        Ok(())
    }
}

/// V29-#1 1c：读某层该键 sealed 密文（base64 解码;空串/缺失/解码失败=None——
/// 无条目可清）。purge 由 sealer 按 blob 魔术派发（vault 形=Ok 无外部条目）。
fn sealed_blob_at_layer(
    store: &SettingsStore,
    workspace_id: Option<&str>,
    layer: SettingsLayer,
) -> Option<Vec<u8>> {
    let layers = store.layers.read();
    let ws = match layer {
        SettingsLayer::Workspace => workspace_id.map(str::to_string),
        _ => None,
    };
    let raw = layers
        .get(&(layer, ws))
        .and_then(|l| l.values.get(CLOUD_API_KEY_SEALED))?;
    let s = raw.as_str()?;
    if s.is_empty() {
        return None;
    }
    base64_decode(s)
}

/// S-03：解析某键的现存层（Workspace>User>System——与 get_effective 同序）。
/// 惰性迁移写回原层（避免跨层复制致有效值分叉）。
fn resolve_secret_origin_layer(
    store: &SettingsStore,
    workspace_id: Option<&str>,
    key: &str,
) -> Option<SettingsLayer> {
    let layers = store.layers.read();
    if let Some(ws) = workspace_id {
        if layers
            .get(&(SettingsLayer::Workspace, Some(ws.to_string())))
            .is_some_and(|l| l.values.contains_key(key))
        {
            return Some(SettingsLayer::Workspace);
        }
    }
    if layers
        .get(&(SettingsLayer::User, None))
        .is_some_and(|l| l.values.contains_key(key))
    {
        return Some(SettingsLayer::User);
    }
    if layers
        .get(&(SettingsLayer::System, None))
        .is_some_and(|l| l.values.contains_key(key))
    {
        return Some(SettingsLayer::System);
    }
    None
}

/// base64 标准编码（无新增依赖——serde 工作区内已有 base64 传递依赖，此处
/// 手写避免 version 漂移；输入输出均为短密文，性能不敏感）。
fn base64_encode(data: &[u8]) -> String {
    const TBL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(TBL[(n >> 18) as usize & 63] as char);
        out.push(TBL[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            TBL[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TBL[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

/// base64 标准解码（与 [`base64_encode`] 对偶；非法输入 → None）。
fn base64_decode(s: &str) -> Option<Vec<u8>> {
    const INV: fn(u8) -> Option<u32> = |c: u8| match c {
        b'A'..=b'Z' => Some((c - b'A') as u32),
        b'a'..=b'z' => Some((c - b'a' + 26) as u32),
        b'0'..=b'9' => Some((c - b'0' + 52) as u32),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    };
    let bytes: Vec<u8> = s.bytes().filter(|&c| c != b'=').collect();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        if chunk.len() == 1 {
            return None;
        }
        let mut n: u32 = 0;
        for (i, &c) in chunk.iter().enumerate() {
            n |= INV(c)? << (18 - 6 * i);
        }
        out.push((n >> 16) as u8);
        if chunk.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if chunk.len() > 3 {
            out.push(n as u8);
        }
    }
    Some(out)
}

/// 系统设置顶层聚合
pub struct SystemSettings {
    pub store: SettingsStore,
    pub theme: ThemeManager,
    pub shortcuts: ShortcutManager,
    /// AI 推理设置（V19 §7.2 / §13.1）。
    pub ai: AISettings,
}

impl Default for SystemSettings {
    fn default() -> Self {
        Self::new()
    }
}

impl SystemSettings {
    pub fn new() -> Self {
        let store = SettingsStore::new();
        Self::new_with_store(store)
    }

    /// 用一个外部 `SettingsStore` 装载顶层设置；`ai` 子结构通过
    /// [`AISettings::load_from`] 从 store 读取（合并 Workspace > User > System）。
    /// store 为空时退化为 `AISettings::default()`，行为可观察地与原 `new()` 等价。
    ///
    /// **本轮限制**：`SettingsStore` 本身仍是内存版（`HashMap` 模拟 SQLite，
    /// 见模块首段简化说明）。真 SQLite 持久化留下轮；本轮接通的是
    /// `ai` 字段与 store 之间的读写电缆（让未来的写入 / Tauri command /
    /// 设置界面有地方落了之后即生效）。
    pub fn new_with_store(store: SettingsStore) -> Self {
        let ai = AISettings::load_from(&store, None);
        Self {
            store,
            theme: ThemeManager::new(),
            shortcuts: ShortcutManager::new(),
            ai,
        }
    }
}

/// 设置 schema 描述（用于前端展示与校验）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingsSchema {
    pub key: String,
    pub description: String,
    pub default_value: serde_json::Value,
    pub layer: SettingsLayer,
    pub editable: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    /// DK-37 测试用确定性密封器（XOR 演示级——真实实现见 aurora-security
    /// 的 `VaultSecretSealer`，DEK AES-GCM）。仅验证 seam 语义，不冒充安全。
    #[derive(Default)]
    struct MockSealer;
    impl SecretSealer for MockSealer {
        fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
            Ok(plaintext.iter().map(|b| b ^ 0x5A).collect())
        }
        fn unseal(&self, sealed: &[u8]) -> Result<Vec<u8>, String> {
            Ok(sealed.iter().map(|b| b ^ 0x5A).collect())
        }
    }

    // --- Layered storage ---

    #[test]
    fn test_settings_layer_priority() {
        assert!(SettingsLayer::Workspace.priority() > SettingsLayer::User.priority());
        assert!(SettingsLayer::User.priority() > SettingsLayer::System.priority());
    }

    #[test]
    fn test_settings_set_get_layer() {
        let store = SettingsStore::new();
        store.set(SettingsLayer::System, None, "lang", serde_json::json!("en"));
        assert_eq!(
            store.get_layer_value(SettingsLayer::System, None, "lang"),
            Some(serde_json::json!("en"))
        );
    }

    #[test]
    fn test_settings_effective_resolution() {
        let store = SettingsStore::new();
        store.set(
            SettingsLayer::System,
            None,
            "theme",
            serde_json::json!("light"),
        );
        store.set(
            SettingsLayer::User,
            None,
            "theme",
            serde_json::json!("dark"),
        );
        // User 覆盖 System
        assert_eq!(
            store.get_effective(None, "theme"),
            Some(serde_json::json!("dark"))
        );
    }

    #[test]
    fn test_settings_workspace_overrides_user() {
        let store = SettingsStore::new();
        store.set(SettingsLayer::User, None, "lang", serde_json::json!("en"));
        store.set(
            SettingsLayer::Workspace,
            Some("ws1"),
            "lang",
            serde_json::json!("zh"),
        );
        assert_eq!(
            store.get_effective(Some("ws1"), "lang"),
            Some(serde_json::json!("zh"))
        );
        // 不同 workspace 不受影响
        assert_eq!(
            store.get_effective(Some("ws2"), "lang"),
            Some(serde_json::json!("en"))
        );
    }

    #[test]
    fn test_settings_effective_all_merge() {
        let store = SettingsStore::new();
        store.set(SettingsLayer::System, None, "a", serde_json::json!(1));
        store.set(SettingsLayer::User, None, "b", serde_json::json!(2));
        store.set(
            SettingsLayer::Workspace,
            Some("ws1"),
            "c",
            serde_json::json!(3),
        );
        let merged = store.get_effective_all(Some("ws1"));
        assert_eq!(merged.get("a"), Some(&serde_json::json!(1)));
        assert_eq!(merged.get("b"), Some(&serde_json::json!(2)));
        assert_eq!(merged.get("c"), Some(&serde_json::json!(3)));
    }

    /// 评估卡（12-27）: 层键可达矩阵锁定——`get_effective` 只读三格
    /// `(Workspace, Some(ws))`/`(User, None)`/`(System, None)`。
    #[test]
    fn v30_eval_layer_key_reachability_matrix() {
        let store = SettingsStore::new();
        store.set(SettingsLayer::System, None, "k", serde_json::json!(0));
        store.set(SettingsLayer::User, None, "k", serde_json::json!(1));
        store.set(
            SettingsLayer::Workspace,
            Some("ws"),
            "k",
            serde_json::json!(2),
        );
        assert_eq!(
            store.get_effective(Some("ws"), "k"),
            Some(serde_json::json!(2)),
            "Workspace+ws 最优先"
        );
        assert_eq!(
            store.get_effective(None, "k"),
            Some(serde_json::json!(1)),
            "无 ws=User"
        );
        assert_eq!(
            store.get_effective(Some("other"), "k"),
            Some(serde_json::json!(1)),
            "他 ws 无 Workspace 格→回落 User"
        );
        // Workspace 格不被无 ws 读取读到;Workspace+None 格不存在
        assert_eq!(
            store.get_layer_value(SettingsLayer::Workspace, Some("ws"), "k"),
            Some(serde_json::json!(2))
        );
        assert!(store
            .get_layer_value(SettingsLayer::Workspace, None, "k")
            .is_none());
        // unset 只打本格
        assert!(store.unset(SettingsLayer::Workspace, Some("ws"), "k"));
        assert_eq!(
            store.get_effective(Some("ws"), "k"),
            Some(serde_json::json!(1)),
            "删 Workspace 格后回落 User"
        );
        assert!(!store.unset(SettingsLayer::User, None, "nope"));
        assert!(store.unset(SettingsLayer::User, None, "k"));
        assert_eq!(
            store.get_effective(None, "k"),
            Some(serde_json::json!(0)),
            "清 User 后回落 System"
        );
    }

    /// 带 ws 写非 Workspace 层=死区——debug 断言拦截（release 仅 warn,行为不变）。
    #[cfg(debug_assertions)]
    #[test]
    #[should_panic(expected = "workspace_id 仅 Workspace 层有意义")]
    fn v30_eval_dead_zone_write_is_caught_in_debug() {
        let store = SettingsStore::new();
        store.set(SettingsLayer::User, Some("ws"), "k", serde_json::json!(1));
    }

    #[test]
    fn test_settings_unset() {
        let store = SettingsStore::new();
        store.set(SettingsLayer::User, None, "k", serde_json::json!("v"));
        assert!(store.unset(SettingsLayer::User, None, "k"));
        assert!(store
            .get_layer_value(SettingsLayer::User, None, "k")
            .is_none());
    }

    #[test]
    fn test_settings_migration() {
        let store = SettingsStore::new();
        let initial = store.version().schema_version;
        store.migrate(vec![
            (
                "m1".to_string(),
                Box::new(|s: &SettingsStore| {
                    s.set(
                        SettingsLayer::System,
                        None,
                        "migrated",
                        serde_json::json!(true),
                    );
                }) as Box<dyn Fn(&SettingsStore)>,
            ),
            (
                "m2".to_string(),
                Box::new(|s: &SettingsStore| {
                    s.set(
                        SettingsLayer::System,
                        None,
                        "migrated2",
                        serde_json::json!(true),
                    );
                }) as Box<dyn Fn(&SettingsStore)>,
            ),
        ]);
        let v = store.version();
        assert_eq!(v.schema_version, initial + 2);
        assert!(v.migrations_applied.contains(&"m1".to_string()));
        assert!(v.migrations_applied.contains(&"m2".to_string()));
        assert_eq!(
            store.get_layer_value(SettingsLayer::System, None, "migrated"),
            Some(serde_json::json!(true))
        );
    }

    // --- Theme ---

    #[test]
    fn test_theme_modes() {
        assert_eq!(Theme::light().mode, ThemeMode::Light);
        assert_eq!(Theme::dark().mode, ThemeMode::Dark);
        assert_eq!(Theme::sepia().mode, ThemeMode::Sepia);
        assert_eq!(Theme::high_contrast().mode, ThemeMode::HighContrast);
    }

    #[test]
    fn test_theme_manager_switch() {
        let tm = ThemeManager::new();
        tm.set_mode(ThemeMode::Dark);
        assert_eq!(tm.current_theme().mode, ThemeMode::Dark);
        tm.set_mode(ThemeMode::Sepia);
        assert_eq!(tm.current_theme().mode, ThemeMode::Sepia);
    }

    #[test]
    fn test_design_tokens_merge() {
        let base = DesignTokens::light();
        let override_tokens = DesignTokens {
            bg_primary: String::new(),
            bg_secondary: String::new(),
            text_primary: "#333333".into(),
            text_secondary: String::new(),
            accent: String::new(),
            border: String::new(),
            font_size_base: String::new(),
        };
        let merged = base.merge(&override_tokens);
        assert_eq!(merged.text_primary, "#333333");
        // 未覆盖的保持 base
        assert_eq!(merged.bg_primary, base.bg_primary);
    }

    /// B-03/ADR-006: 字段集合比对——tokens.ts（真源）color 键集合与本 ADR
    /// 映射表 Rust 侧常量一致;漂移即红（进 CI DoD 3）。
    #[test]
    fn b03_token_mapping_consistency() {
        // ADR-006 §3.1 锁定的 tokens.ts color 键集合（真源快照）
        const TS_COLOR_KEYS: [&str; 12] = [
            "bgBase",
            "bgSurface",
            "bgElevated",
            "accentPrimary",
            "accentPrimaryBright",
            "fgPrimary",
            "fgSecondary",
            "fgDisabled",
            "semanticSuccess",
            "semanticWarning",
            "semanticDanger",
            "accentFocus",
        ];
        // 解析 tokens.ts（include_str 相对 crate 根——paths 由 env 锚）
        let ts = include_str!("../../../../apps/desktop/src/design/tokens.ts");
        let color_block = ts
            .split("color: {")
            .nth(1)
            .and_then(|r| r.split("},").next())
            .expect("tokens.ts color 块缺失（真源文件漂移——ADR-006 红线）");
        let mut parsed: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();
        for line in color_block.lines() {
            let l = line.trim();
            // "bgBase: "#10151C"," 形态键抽取
            if let Some(k) = l.split(':').next() {
                let k = k.trim();
                if !k.is_empty()
                    && k.chars()
                        .next()
                        .map(|c| c.is_ascii_lowercase())
                        .unwrap_or(false)
                    && !k.starts_with('/')
                {
                    parsed.insert(k.to_string());
                }
            }
        }
        let expected: std::collections::BTreeSet<&str> = TS_COLOR_KEYS.iter().copied().collect();
        // U-03/V26.1: ADR-006 修订——基线 12 键锁定（核心语义面,缺失/漂移
        // 即红）+ 扩展域超集允许（U-02 二段语义域 39 键——消费面收编登记）。
        // 总量登记防无序膨胀: 超过 V26.1 登记数须先改本常量+ADR 同步。
        const V261_REGISTERED_TOTAL: usize = 103;
        for k in expected.iter() {
            assert!(
                parsed.contains(*k),
                "ADR-006 基线键缺失: {k}（真源漂移——ADR/代码两方同改）"
            );
        }
        assert_eq!(
            parsed.len(),
            V261_REGISTERED_TOTAL,
            "tokens.ts color 键总量与 ADR-006 §3.1 V26.1 登记数不符——             新增令牌须同步 ADR 登记表+本常量（防无序膨胀）"
        );
        // Rust 投影字段（ADR §3.2）——结构字段名编译期存在性由下断言锁
        let d = DesignTokens::dark();
        let _ = (
            d.bg_primary.as_str(),
            d.bg_secondary.as_str(),
            d.text_primary.as_str(),
        );
    }

    /// B-03/ADR-006: 对比度守卫——暗/亮两套正文对比度 ≥4.5:1（WCAG;
    /// DoD 4 自动化校验）。相对亮度按 WCAG 公式。
    fn b03_rel_lum(hex: &str) -> f64 {
        let h = hex.trim_start_matches('#');
        let r = u8::from_str_radix(&h[0..2], 16).unwrap() as f64 / 255.0;
        let g = u8::from_str_radix(&h[2..4], 16).unwrap() as f64 / 255.0;
        let b = u8::from_str_radix(&h[4..6], 16).unwrap() as f64 / 255.0;
        let f = |c: f64| {
            if c <= 0.03928 {
                c / 12.92
            } else {
                ((c + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    fn b03_contrast(fg: &str, bg: &str) -> f64 {
        let (l1, l2) = (b03_rel_lum(fg), b03_rel_lum(bg));
        let (hi, lo) = if l1 > l2 { (l1, l2) } else { (l2, l1) };
        (hi + 0.05) / (lo + 0.05)
    }

    #[test]
    fn b03_contrast_guard() {
        // ADR-006 §4.2: 两套基线正文对比度双验（tokens.ts 真源色值快照）
        // 暗色: fgPrimary #E8EDF2 / bgBase #10151C; fgSecondary #9AA7B4 / bgBase
        assert!(
            b03_contrast("#E8EDF2", "#10151C") >= 4.5,
            "暗色正文 textPrimary 对比度不足"
        );
        assert!(
            b03_contrast("#9AA7B4", "#10151C") >= 4.5,
            "暗色次文 textSecondary 对比度不足"
        );
        // 亮色: Rust 投影 light()（#1a1a1a / #ffffff;#666666 / #ffffff）
        let light = DesignTokens::light();
        assert!(
            b03_contrast(&light.text_primary, &light.bg_primary) >= 4.5,
            "亮色正文不足"
        );
        assert!(
            b03_contrast(&light.text_secondary, &light.bg_primary) >= 4.5,
            "亮色次文不足"
        );
    }

    #[test]
    fn test_css_variables_output() {
        let tokens = DesignTokens::dark();
        let css = tokens.to_css_variables();
        assert!(css.starts_with(":root {"));
        assert!(css.contains("--bg-primary: #1a1a1a;"));
        assert!(css.contains("--accent: #4d9fff;"));
    }

    #[test]
    fn test_theme_override_applied() {
        let tm = ThemeManager::new();
        tm.set_mode(ThemeMode::Light);
        tm.set_override(DesignTokens {
            bg_primary: "#custom".into(),
            bg_secondary: String::new(),
            text_primary: String::new(),
            text_secondary: String::new(),
            accent: String::new(),
            border: String::new(),
            font_size_base: String::new(),
        });
        let theme = tm.current_theme();
        assert_eq!(theme.tokens.bg_primary, "#custom");
        assert_eq!(
            theme.tokens.text_primary,
            DesignTokens::light().text_primary
        );
    }

    // --- Shortcuts ---

    #[test]
    fn test_platform_modifier() {
        assert_eq!(Platform::Mac.primary_modifier(), "Cmd");
        assert_eq!(Platform::Windows.primary_modifier(), "Ctrl");
        assert_eq!(Platform::Linux.primary_modifier(), "Ctrl");
    }

    #[test]
    fn test_shortcut_binding_for_platform_mac() {
        let b = ShortcutBinding::new(ShortcutScope::Global, "K", vec!["Ctrl".into()]);
        let mac = b.for_platform(Platform::Mac);
        assert_eq!(mac.modifiers, vec!["Cmd".to_string()]);
        let win = b.for_platform(Platform::Windows);
        assert_eq!(win.modifiers, vec!["Ctrl".to_string()]);
    }

    #[test]
    fn test_shortcut_signature_normalized() {
        let b1 = ShortcutBinding::new(
            ShortcutScope::Editor,
            "K",
            vec!["Ctrl".into(), "Shift".into()],
        );
        let b2 = ShortcutBinding::new(
            ShortcutScope::Editor,
            "k",
            vec!["Shift".into(), "Ctrl".into()],
        );
        // 顺序不同、大小写不同 → 签名相同
        assert_eq!(b1.signature(), b2.signature());
    }

    #[test]
    fn test_shortcut_conflict_detection() {
        let sm = ShortcutManager::new();
        let b1 = ShortcutBinding::new(ShortcutScope::Global, "K", vec!["Ctrl".into()]);
        let b2 = ShortcutBinding::new(ShortcutScope::Global, "k", vec!["Ctrl".into()]);
        sm.register(Shortcut {
            id: "s1".into(),
            name: "open".into(),
            description: "".into(),
            binding: b1,
            platform: Platform::Windows,
        });
        sm.register(Shortcut {
            id: "s2".into(),
            name: "search".into(),
            description: "".into(),
            binding: b2,
            platform: Platform::Windows,
        });
        let conflicts = sm.detect_conflicts();
        assert_eq!(conflicts.len(), 1);
        assert_eq!(conflicts[0].shortcuts.len(), 2);
    }

    #[test]
    fn test_shortcut_no_conflict_across_platforms() {
        let sm = ShortcutManager::new();
        let b = ShortcutBinding::new(ShortcutScope::Global, "K", vec!["Ctrl".into()]);
        sm.register(Shortcut {
            id: "s1".into(),
            name: "open".into(),
            description: "".into(),
            binding: b.clone(),
            platform: Platform::Mac,
        });
        sm.register(Shortcut {
            id: "s2".into(),
            name: "open".into(),
            description: "".into(),
            binding: b,
            platform: Platform::Windows,
        });
        // 不同平台不冲突
        assert_eq!(sm.detect_conflicts().len(), 0);
    }

    #[test]
    fn test_shortcut_no_conflict_across_scopes() {
        let sm = ShortcutManager::new();
        let b = ShortcutBinding::new(ShortcutScope::Global, "K", vec!["Ctrl".into()]);
        sm.register(Shortcut {
            id: "s1".into(),
            name: "global".into(),
            description: "".into(),
            binding: b.clone(),
            platform: Platform::Windows,
        });
        let b2 = ShortcutBinding::new(ShortcutScope::Editor, "K", vec!["Ctrl".into()]);
        sm.register(Shortcut {
            id: "s2".into(),
            name: "editor".into(),
            description: "".into(),
            binding: b2,
            platform: Platform::Windows,
        });
        assert_eq!(sm.detect_conflicts().len(), 0);
    }

    #[test]
    fn test_shortcut_update_binding() {
        let sm = ShortcutManager::new();
        sm.register(Shortcut {
            id: "s1".into(),
            name: "open".into(),
            description: "".into(),
            binding: ShortcutBinding::new(ShortcutScope::Global, "K", vec!["Ctrl".into()]),
            platform: Platform::Windows,
        });
        let ok = sm.update_binding(
            "s1",
            ShortcutBinding::new(ShortcutScope::Global, "P", vec!["Ctrl".into()]),
        );
        assert!(ok);
        assert_eq!(sm.find("s1").unwrap().binding.key, "P");
    }

    #[test]
    fn test_shortcut_for_platform_filters() {
        let sm = ShortcutManager::new();
        sm.register(Shortcut {
            id: "s1".into(),
            name: "open".into(),
            description: "".into(),
            binding: ShortcutBinding::new(ShortcutScope::Global, "K", vec!["Ctrl".into()]),
            platform: Platform::Mac,
        });
        sm.register(Shortcut {
            id: "s2".into(),
            name: "open".into(),
            description: "".into(),
            binding: ShortcutBinding::new(ShortcutScope::Global, "K", vec!["Ctrl".into()]),
            platform: Platform::Windows,
        });
        let mac = sm.for_platform(Platform::Mac);
        assert_eq!(mac.len(), 1);
        assert_eq!(mac[0].binding.modifiers, vec!["Cmd".to_string()]);
    }

    #[test]
    fn test_system_settings_aggregate() {
        let s = SystemSettings::new();
        s.store
            .set(SettingsLayer::User, None, "k", serde_json::json!("v"));
        s.theme.set_mode(ThemeMode::Dark);
        s.shortcuts.register(Shortcut {
            id: "s1".into(),
            name: "test".into(),
            description: "".into(),
            binding: ShortcutBinding::new(ShortcutScope::Global, "T", vec![]),
            platform: Platform::Linux,
        });
        assert_eq!(
            s.store.get_effective(None, "k"),
            Some(serde_json::json!("v"))
        );
        assert_eq!(s.theme.current_theme().mode, ThemeMode::Dark);
        assert_eq!(s.shortcuts.list().len(), 1);
    }

    // ----- AISettings::load_from / save_to (V19 §16 / §7.2) ------------------

    #[test]
    fn test_ai_settings_load_from_empty_store_returns_default() {
        let store = SettingsStore::new();
        let loaded = AISettings::load_from(&store, None);
        let default = AISettings::default();
        assert_eq!(loaded.ollama_base_url, default.ollama_base_url);
        assert_eq!(loaded.ollama_model, default.ollama_model);
        assert_eq!(loaded.cloud_base_url, default.cloud_base_url);
        assert_eq!(loaded.cloud_api_key, default.cloud_api_key);
        assert_eq!(loaded.cloud_model, default.cloud_model);
        assert_eq!(loaded.strategy, default.strategy);
        // 也验证 cloud_configured() 与默认一致（应 false）。
        assert!(!loaded.cloud_configured());
    }

    #[test]
    fn test_ai_settings_load_from_store_overrides_default() {
        let store = SettingsStore::new();
        store.set(
            SettingsLayer::System,
            None,
            "ai.ollama_base_url",
            serde_json::json!("http://other:1234"),
        );
        store.set(
            SettingsLayer::User,
            None,
            "ai.ollama_model",
            serde_json::json!("qwen2.5"),
        );
        // User 覆盖 System 应在 get_effective 层做（这是 SettingsStore 的责，
        // AISettings::load_from 只消费）。这里验证 User 层确实生效。
        store.set(
            SettingsLayer::User,
            None,
            "ai.cloud_base_url",
            serde_json::json!("https://api.openai.com/v1"),
        );
        store.set(
            SettingsLayer::User,
            None,
            "ai.cloud_api_key",
            serde_json::json!("sk-test"),
        );
        store.set(
            SettingsLayer::User,
            None,
            "ai.cloud_model",
            serde_json::json!("gpt-4o-mini"),
        );
        store.set(
            SettingsLayer::User,
            None,
            "ai.strategy",
            serde_json::json!("auto"),
        );

        let loaded = AISettings::load_from(&store, None);
        assert_eq!(loaded.ollama_base_url, "http://other:1234");
        assert_eq!(loaded.ollama_model, "qwen2.5");
        assert_eq!(
            loaded.cloud_base_url.as_deref(),
            Some("https://api.openai.com/v1")
        );
        assert_eq!(loaded.cloud_api_key.as_deref(), Some("sk-test"));
        assert_eq!(loaded.cloud_model.as_deref(), Some("gpt-4o-mini"));
        assert_eq!(
            loaded.strategy,
            crate::l3_domain::ai_system::InferenceStrategy::Auto
        );
        assert!(loaded.cloud_configured());
    }

    #[test]
    fn test_ai_settings_save_then_load_roundtrip() {
        let store = SettingsStore::new();
        let original = AISettings {
            ollama_base_url: "http://gpu-box:11434".into(),
            ollama_model: "deepseek-r1".into(),
            cloud_base_url: Some("https://api.deepseek.com".into()),
            cloud_api_key: Some("sk-abc".into()),
            cloud_model: Some("deepseek-chat".into()),
            strategy: crate::l3_domain::ai_system::InferenceStrategy::CloudOnly,
        };
        // DK-37：key 走 sealed 通道，其余字段走 save_to。
        let s = MockSealer;
        original.save_to(&store, SettingsLayer::User, None);
        original
            .save_secret_to(&store, SettingsLayer::User, None, &s)
            .unwrap();

        let loaded = AISettings::load_secret_from(&store, None, &s);
        assert_eq!(loaded.ollama_base_url, original.ollama_base_url);
        assert_eq!(loaded.ollama_model, original.ollama_model);
        assert_eq!(loaded.cloud_base_url, original.cloud_base_url);
        assert_eq!(loaded.cloud_api_key, original.cloud_api_key);
        assert_eq!(loaded.cloud_model, original.cloud_model);
        assert_eq!(loaded.strategy, original.strategy);
        assert!(loaded.cloud_configured());
    }

    #[test]
    fn test_ai_settings_load_bad_type_falls_back_to_default() {
        let store = SettingsStore::new();
        // 数字而非 String —— 应不 panic、保留默认。
        store.set(
            SettingsLayer::System,
            None,
            "ai.ollama_base_url",
            serde_json::json!(42),
        );
        // strategy 写个无意义的对象 —— serde 反序列化失败 → warn! 并保留默认。
        store.set(
            SettingsLayer::User,
            None,
            "ai.strategy",
            serde_json::json!({ "foo": "bar" }),
        );
        // cloud 三元组写空串 —— 空串视作 None。
        store.set(
            SettingsLayer::User,
            None,
            "ai.cloud_api_key",
            serde_json::json!(""),
        );

        let loaded = AISettings::load_from(&store, None);
        let default = AISettings::default();
        assert_eq!(loaded.ollama_base_url, default.ollama_base_url);
        assert_eq!(loaded.strategy, default.strategy);
        assert_eq!(loaded.cloud_api_key, None);
        assert!(!loaded.cloud_configured());
    }

    #[test]
    fn test_system_settings_new_loads_ai_from_store() {
        // 直接覆盖生产路径：SystemSettings::new_with_store(store) → ai 字段
        // 应反映 store 内容。
        let store = SettingsStore::new();
        store.set(
            SettingsLayer::System,
            None,
            "ai.ollama_model",
            serde_json::json!("phi3"),
        );
        let s = SystemSettings::new_with_store(store);
        assert_eq!(s.ai.ollama_model, "phi3");
    }

    /// V29-#1 1c 测用: 记录 purge 调用的密封器（seal=伪引用 blob——形态由 purge
    /// 侧按魔术派发,core 不认 tag;此处仅断言「有效 sealed 原文被送达 purge」）。
    #[derive(Default)]
    struct PurgeRecorder {
        purged: std::sync::Mutex<Vec<Vec<u8>>>,
        fail: bool,
    }
    impl SecretSealer for PurgeRecorder {
        fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
            let mut b = b"fake-ext-ref:".to_vec();
            b.extend_from_slice(plaintext);
            Ok(b)
        }
        fn unseal(&self, sealed: &[u8]) -> Result<Vec<u8>, String> {
            Ok(sealed
                .strip_prefix(b"fake-ext-ref:")
                .unwrap_or(sealed)
                .to_vec())
        }
        fn seal_alg(&self) -> &str {
            SEAL_ALG_KEYCHAIN_V1
        }
        fn purge(&self, sealed: &[u8]) -> Result<(), String> {
            self.purged.lock().unwrap().push(sealed.to_vec());
            if self.fail {
                Err("backend down".into())
            } else {
                Ok(())
            }
        }
    }

    /// V29-#1 1c: 显式清空 → 有效 sealed（含**跨层**——User 层旧值,工作区层写入）
    /// 原文送达 purge;所在层 sealed 同清（防下层旧值复活）;legacy 明文同清。
    #[test]
    fn v29_1_clear_purges_external_entry_and_cross_layer() {
        let store = SettingsStore::new();
        let sealer = PurgeRecorder::default();
        AISettings {
            cloud_api_key: Some("sk-secret-1".into()),
            ..AISettings::default()
        }
        .save_secret_to(&store, SettingsLayer::User, None, &sealer)
        .unwrap();
        let user_sealed = store
            .get_layer_value(SettingsLayer::User, None, CLOUD_API_KEY_SEALED)
            .and_then(|v| v.as_str().map(str::to_string))
            .unwrap();
        assert!(!user_sealed.is_empty(), "前置: User 层 sealed 已写");

        // 跨层清空: 写入层=Workspace(ws1),有效值在 User 层。
        AISettings::default()
            .save_secret_to(&store, SettingsLayer::Workspace, Some("ws1"), &sealer)
            .unwrap();
        let purged = sealer.purged.lock().unwrap();
        assert_eq!(purged.len(), 1, "purge 恰调一次（有效 sealed 原文）");
        assert_eq!(purged[0], b"fake-ext-ref:sk-secret-1");
        drop(purged);
        for (layer, ws) in [
            (SettingsLayer::User, None),
            (SettingsLayer::Workspace, Some("ws1")),
        ] {
            assert_eq!(
                store.get_layer_value(layer, ws, CLOUD_API_KEY_SEALED),
                Some(serde_json::json!("")),
                "{layer:?} sealed 清空"
            );
        }
        assert_eq!(
            store.get_layer_value(SettingsLayer::User, None, CLOUD_API_KEY_PLAIN_LEGACY),
            Some(serde_json::json!("")),
            "legacy 明文同清"
        );
        // 复活防护: 下层（User）旧值不复活。
        let loaded = AISettings::load_secret_from(&store, Some("ws1"), &sealer);
        assert!(loaded.cloud_api_key.is_none(), "跨层清空后不复活");
    }

    /// V29-#1 1c: purge Err 不阻断清空（本地 sealed 已清;残留=钥匙串侧债 warn）;
    /// 幂等: 二次清空无条目→purge 零调。
    #[test]
    fn v29_1_clear_purge_err_does_not_block_and_is_idempotent() {
        let store = SettingsStore::new();
        let sealer = PurgeRecorder {
            fail: true,
            ..Default::default()
        };
        AISettings {
            cloud_api_key: Some("sk-2".into()),
            ..AISettings::default()
        }
        .save_secret_to(&store, SettingsLayer::User, None, &sealer)
        .unwrap();
        AISettings::default()
            .save_secret_to(&store, SettingsLayer::User, None, &sealer)
            .expect("purge Err 不阻断清空");
        assert_eq!(sealer.purged.lock().unwrap().len(), 1);
        assert!(AISettings::load_secret_from(&store, None, &sealer)
            .cloud_api_key
            .is_none());
        // 二次清空: sealed 已空 → 无条目可清。
        AISettings::default()
            .save_secret_to(&store, SettingsLayer::User, None, &sealer)
            .unwrap();
        assert_eq!(sealer.purged.lock().unwrap().len(), 1, "幂等: 不重复 purge");
    }

    /// V30-#1 段②: 一元门——key 已设即开（base_url/model 未设→缺省端点由装配层
    /// 解析）;key 未设→false（端点齐备也不开）。既有三元组测（roundtrip/清空/
    /// 默认）在新语义下结论不变（key 有/无对应）。
    #[test]
    fn v30_1_cloud_configured_is_unary_on_key() {
        let key_only = AISettings {
            cloud_api_key: Some("sk-1".into()),
            cloud_base_url: None,
            cloud_model: None,
            ..AISettings::default()
        };
        assert!(key_only.cloud_configured(), "key 即开");
        let no_key = AISettings {
            cloud_api_key: None,
            cloud_base_url: Some("https://api.example.com/v1".into()),
            cloud_model: Some("m".into()),
            ..AISettings::default()
        };
        assert!(!no_key.cloud_configured(), "无 key 不开");
        assert!(!AISettings::default().cloud_configured());
    }
}
