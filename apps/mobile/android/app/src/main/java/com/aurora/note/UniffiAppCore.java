package com.aurora.note;

/**
 * JNI bindings for aurora-mobile-ffi native library.
 */
public class UniffiAppCore {

    static {
        try {
            System.loadLibrary("aurora_mobile_ffi");
        } catch (UnsatisfiedLinkError e) {
            throw new RuntimeException("Failed to load aurora_mobile_ffi: " + e.getMessage());
        }
    }

    private long handle;

    public static class NoteSummary {
        public final String id;
        public final String title;
        public final String updatedAt;
        /** DK-07 S4: 加密级别（"none" | "aes256gcm"）— UI 锁标数据面 */
        public final String encryption;

        public NoteSummary(String id, String title, String updatedAt, String encryption) {
            this.id = id;
            this.title = title;
            this.updatedAt = updatedAt;
            this.encryption = encryption;
        }
    }

    public static class SearchResult {
        public final String noteId;
        public final String title;
        public final String snippet;
        public final double score;

        public SearchResult(String noteId, String title, String snippet, double score) {
            this.noteId = noteId;
            this.title = title;
            this.snippet = snippet;
            this.score = score;
        }
    }

    public UniffiAppCore(String dataDir) throws Exception {
        handle = nativeNew(dataDir);
        if (handle == 0) {
            throw new Exception("Failed to initialize core");
        }
    }

    /** native 句柄（供 SyncEngine JNI 桥使用）。 */
    long handle() {
        return handle;
    }

    /** 查询「仅 Wi-Fi 同步」（DK-08 §7.3；fallback 恒 false）。 */
    public boolean getWifiOnly() throws Exception {
        return nativeGetWifiOnly(handle);
    }

    /** 设置「仅 Wi-Fi 同步」（KV 持久化 + 门即时切换）。 */
    public void setWifiOnly(boolean on) throws Exception {
        nativeSetWifiOnly(handle, on);
    }

    // ------------------------------------------------------------------
    // DK-49：移动端同步数据面（对齐桌面 sync_commands 七函数 —
    // JSON 字符串返回与桌面 DTO 同构；错误抛 Exception 由 bridge 层 catch）。
    // ------------------------------------------------------------------

    /** 函数 1：同步状态聚合 JSON（gate/wifi_only/queue_len/pending_*）。 */
    public String syncStatus() {
        return nativeSyncStatus(handle);
    }

    /** 函数 2：离线队列明细 JSON 数组（QueueItemDto 同构）。 */
    public String queueList() {
        return nativeQueueList(handle);
    }

    /** 函数 3：手动补发 JSON（DrainReportDto 同构）；前置不满足抛异常。 */
    public String queueDrain() throws Exception {
        String r = nativeQueueDrain(handle);
        if (r == null) {
            throw new Exception("queue drain failed (native threw)");
        }
        return r;
    }

    /** 函数 4：待处理冲突合并视图 JSON 数组（ConflictDto 同构）。 */
    public String conflictList() {
        return nativeConflictList(handle);
    }

    /** 函数 5：真冲突副本闭环（mark_resolved — 副本留存人工确认）。 */
    public void conflictResolve(String artifactId) throws Exception {
        nativeConflictResolve(handle, artifactId);
    }

    /** 函数 6：语义冲突解决（LocalWins/RemoteWins/LastWriteWins/Branch）。 */
    public void conflictResolveSemantic(String conflictId, String resolution) throws Exception {
        nativeConflictResolveSemantic(handle, conflictId, resolution);
    }

    /** DK-49 装配辅助：挂接 P2P 引擎（startSyncEngine 注入，drain 通道）。 */
    public void attachSyncEngine(SyncEngine engine) {
        nativeAttachSyncEngine(handle, engine.engineHandle());
    }

    /** DK-49 装配辅助：摘除 P2P 引擎（closeSyncEngine 注销）。 */
    public void detachSyncEngine() {
        nativeDetachSyncEngine(handle);
    }

    public String createNote(String title) throws Exception {
        String id = nativeCreateNote(handle, title);
        if (id == null) {
            throw new Exception("Failed to create note");
        }
        return id;
    }

    public java.util.List<NoteSummary> listNotes() {
        int count = nativeListNotesCount(handle);
        java.util.List<NoteSummary> notes = new java.util.ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            String[] parts = nativeGetNote(handle, i);
            if (parts != null && parts.length >= 4) {
                notes.add(new NoteSummary(parts[0], parts[1], parts[2], parts[3]));
            }
        }
        return notes;
    }

    /** DK-07 S4 + V29-#5②: 设置笔记加密级别——JSON `{"ok":true}` /
     *  `{"ok":false,"err":"<原文>"}`（Err 原文透传;fail-closed 不变）。 */
    public String setNoteEncryption(String noteId, String level) {
        return nativeSetNoteEncryption(handle, noteId, level);
    }

    /** V30-#2 段①: 云端 AI 密钥状态——JSON `{"ok":true,"has_key":…,"alg":…,"masked":…,"active":…}` /
     *  `{"ok":false,"err":"<原文>"}`（桌面 CloudKeyStatus 契约同形 snake_case;key 不回显——仅尾 4 位）。 */
    public String getCloudApiKeyStatus() {
        return nativeGetCloudApiKeyStatus(handle);
    }

    /** V30-#2 段①: 存/清云端 AI 密钥（空串=清）——`{"ok":true}` /
     *  `{"ok":false,"err":"<原文>"}`（存后云端 provider 热重建,同会话即时生效）。 */
    public String setCloudApiKey(String key) {
        return nativeSetCloudApiKey(handle, key);
    }

    /** V31-#1 段①: 云端 AI 端点状态——JSON `{"ok":true,"base_url":…,"model":…,
     *  "base_url_is_default":…,"model_is_default":…}` / `{"ok":false,"err":…}`
     *  （desktop CloudEndpoint 契约同形 snake_case;缺省已回填）。 */
    public String getCloudEndpoint() {
        return nativeGetCloudEndpoint(handle);
    }

    /** V31-#1 段①: 写/清云端 AI 端点（空串=回缺省——清 KV 键）——`{"ok":true}` /
     *  `{"ok":false,"err":…}`（base_url 须 http(s):// 开头;成功后云端 provider 热重建）。 */
    public String setCloudEndpoint(String baseUrl, String model) {
        return nativeSetCloudEndpoint(handle, baseUrl, model);
    }

    /** V32-#1 段①: AI 推理策略——JSON `{"ok":true,"strategy":"local_first|cloud_only|auto"}`
     *  / `{"ok":false,"err":…}`（未设=缺省 local_first;desktop 命令返回同串）。 */
    public String getAiStrategy() {
        return nativeGetAiStrategy(handle);
    }

    /** V32-#1 段①: 写 AI 推理策略——`{"ok":true,"strategy":"<有效值>"}` /
     *  `{"ok":false,"err":…}`（非法值原文透传;成功后云端 fallback 与策略同会话生效）。 */
    public String setAiStrategy(String strategy) {
        return nativeSetAiStrategy(handle, strategy);
    }

    /** V32-#2 段①: 端点「测试连接」（纯探测不写;空串=当前有效值）——
     *  `{"ok":true,"latency_ms":123,"status":200}` / `{"ok":false,"latency_ms":…,"status":null,"err":…}`。 */
    public String testCloudEndpoint(String baseUrl, String model) {
        return nativeTestCloudEndpoint(handle, baseUrl, model);
    }

    /** V33-#4 段①: 上次 AI 调用元数据（只读）——
     *  `{"ok":true,"provider":"cloud","latency_ms":1234,"strategy":"cloud_only","at_unix":…}` /
     *  `{"ok":false,"err":"尚无 AI 调用"}`。 */
    public String getAiLastMeta() {
        return nativeGetAiLastMeta(handle);
    }

    /** V20 Phase 3: 今日专注汇总（JSON 或 null） */
    public String todayFocusSummary() {
        return nativeTodayFocusSummary(handle);
    }

    public java.util.List<SearchResult> searchNotes(String query) {
        int count = nativeSearchCount(handle, query);
        java.util.List<SearchResult> results = new java.util.ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            Object[] parts = nativeGetSearchResult(handle, i, query);
            if (parts != null && parts.length >= 4) {
                String noteId = parts[0] != null ? parts[0].toString() : "";
                String title = parts[1] != null ? parts[1].toString() : "";
                String snippet = parts[2] != null ? parts[2].toString() : "";
                double score = 0;
                if (parts[3] instanceof Number) {
                    score = ((Number) parts[3]).doubleValue();
                }
                results.add(new SearchResult(noteId, title, snippet, score));
            }
        }
        return results;
    }

    public void deleteNote(String noteId) throws Exception {
        int rc = nativeDeleteNote(handle, noteId);
        if (rc != 0) {
            throw new Exception("Failed to delete note: " + noteId);
        }
    }

    public String getNoteContent(String noteId) throws Exception {
        String content = nativeGetNoteContent(handle, noteId);
        if (content == null) {
            throw new Exception("Failed to get note content: " + noteId);
        }
        return content;
    }

    public void saveNoteContent(String noteId, String content) throws Exception {
        int rc = nativeSaveNoteContent(handle, noteId, content);
        if (rc != 0) {
            throw new Exception("Failed to save note: " + noteId);
        }
    }

    /** 获取笔记 Loro 快照（base64）— ProseMirror 编辑器初始化（DEV-009）。 */
    public String getNoteSnapshot(String noteId) {
        return nativeGetNoteSnapshot(handle, noteId);
    }

    /** 保存 JS 侧 Loro 快照（base64，CRDT 合并语义）。失败返回 false。 */
    public boolean saveNoteSnapshot(String noteId, String snapshotBase64) {
        return nativeSaveNoteSnapshot(handle, noteId, snapshotBase64) != 0;
    }

    /** 时间机器：列出笔记快照元数据（JSON 数组）。失败返回 "[]"。 */
    public String listSnapshots(String noteId) {
        String s = nativeListSnapshots(handle, noteId);
        return s == null ? "[]" : s;
    }

    /** 时间机器：读取指定版本快照正文。失败返回 null。 */
    public String getSnapshotContent(String noteId, int version) {
        return nativeGetSnapshotContent(handle, noteId, version);
    }

    public boolean isFallback() {
        if (handle == 0) return true;
        return nativeIsFallback(handle) != 0;
    }

    public void destroy() {
        if (handle != 0) {
            nativeDestroy(handle);
            handle = 0;
        }
    }

    @Override
    protected void finalize() throws Throwable {
        try { destroy(); } finally { super.finalize(); }
    }

    private static native long nativeNew(String dataDir);
    private static native boolean nativeGetWifiOnly(long handle);
    private static native void nativeSetWifiOnly(long handle, boolean on);
    // DK-49：同步数据面七函数穿链（JSON 字符串返回；attach/detach 为装配辅助）
    private static native String nativeSyncStatus(long handle);
    private static native String nativeQueueList(long handle);
    private static native String nativeQueueDrain(long handle);
    private static native String nativeConflictList(long handle);
    private static native void nativeConflictResolve(long handle, String artifactId);
    private static native void nativeConflictResolveSemantic(long handle, String conflictId, String resolution);
    private static native void nativeAttachSyncEngine(long handle, long engineHandle);
    private static native void nativeDetachSyncEngine(long handle);
    // ------------------------------------------------------------------
    // DK-02 尾回收站 S2（Leo 对向复核补链 2026-10-29——与 Rust JNI export 对齐）
    // ------------------------------------------------------------------

    /** 回收站条目（软删笔记——deleted_at_ms 倒序）。 */
    public static class TrashedNoteItem {
        public final String noteId;
        public final long deletedAtMs;
        public final String title;
        /** 删除时路径快照（S1 旧标记无此字段=null）。 */
        public final String originPath;

        public TrashedNoteItem(String noteId, long deletedAtMs, String title, String originPath) {
            this.noteId = noteId;
            this.deletedAtMs = deletedAtMs;
            this.title = title;
            this.originPath = originPath;
        }
    }

    /** 列出回收站（软删笔记，deleted_at_ms 倒序;桥/域错误降级空列表）。 */
    public java.util.List<TrashedNoteItem> listTrashed() {
        String json = nativeListTrashed(handle);
        java.util.List<TrashedNoteItem> out = new java.util.ArrayList<>();
        if (json == null) return out;
        try {
            org.json.JSONArray arr = new org.json.JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject o = arr.getJSONObject(i);
                out.add(new TrashedNoteItem(
                        o.optString("noteId", ""),
                        o.optLong("deletedAtMs", 0L),
                        o.optString("title", ""),
                        o.has("originPath") && !o.isNull("originPath") ? o.optString("originPath") : null));
            }
        } catch (Exception ignored) {
            // 错误降级空列表（与域方法 warn 惯例一致）
        }
        return out;
    }

    /** 恢复笔记（软删标记移除;失败 false）。 */
    public boolean restoreNote(String noteId) {
        return nativeRestoreNote(handle, noteId);
    }

    /** 彻底删除（仅回收站内可删;失败 false）。 */
    public boolean purgeNote(String noteId) {
        return nativePurgeNote(handle, noteId);
    }

    /** 清理超期回收站（days 天前软删的永久删除）——返回清理条数。 */
    public int purgeExpired(long days) {
        return nativePurgeExpired(handle, days);
    }

    // ------------------------------------------------------------------
    // DK-CALENDAR-02: Event 桥（2026-10-30——与 Rust JNI export 对齐。
    // JSON 字段 snake_case：id/title/start/end/all_day/location/note_id/
    // color/repeat/created_at/updated_at;start/end=RFC3339 字符串。
    // ------------------------------------------------------------------

    /** 日程事件（笔记生态一等公民——与 Task/Note 同层）。 */
    public static class EventItem {
        public final String id;
        public final String title;
        /** RFC3339 UTC 起始时刻。 */
        public final String start;
        /** RFC3339 结束（null=瞬时事件/单日全天）。 */
        public final String end;
        public final boolean allDay;
        public final String location;
        /** 关联笔记 id（生态联动——null=无）。 */
        public final String noteId;
        /** 标签色 0-5。 */
        public final int color;

        public EventItem(String id, String title, String start, String end,
                         boolean allDay, String location, String noteId, int color) {
            this.id = id;
            this.title = title;
            this.start = start;
            this.end = end;
            this.allDay = allDay;
            this.location = location;
            this.noteId = noteId;
            this.color = color;
        }
    }

    private static EventItem parseEvent(org.json.JSONObject o) {
        return new EventItem(
                o.optString("id", ""),
                o.optString("title", ""),
                o.optString("start", ""),
                o.has("end") && !o.isNull("end") ? o.optString("end") : null,
                o.optBoolean("all_day", false),
                o.has("location") && !o.isNull("location") ? o.optString("location") : null,
                o.has("note_id") && !o.isNull("note_id") ? o.optString("note_id") : null,
                o.optInt("color", 0));
    }

    /** 全量事件列表（错误降级空列表）。 */
    public java.util.List<EventItem> listEvents() {
        String json = nativeListEvents(handle);
        java.util.List<EventItem> out = new java.util.ArrayList<>();
        if (json == null) return out;
        try {
            org.json.JSONArray arr = new org.json.JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                out.add(parseEvent(arr.getJSONObject(i)));
            }
        } catch (Exception ignored) {
            // 错误降级空列表（与域方法 warn 惯例一致）
        }
        return out;
    }

    /**
     * CALENDAR-04: 原始 JSON 串直返（含 reminders/repeat 全字段——
     * ReminderScheduler 提醒重扫专用;listEvents() 的 EventItem 强类型
     * 面只取 UI 八字段丢 reminders（Bravo cfd0b32 分层）。
     */
    public String listEventsRaw() {
        String json = nativeListEvents(handle);
        return json == null ? "[]" : json;
    }

    /** 事件创建/更新二合一。全字段 JSON;id 空=新建。成功返 event_id,失败空串。 */
    public String upsertEvent(String eventJson) {
        return nativeUpsertEvent(handle, eventJson);
    }

    /** 删除事件（幂等清场语义同 trash 系）。 */
    public boolean deleteEvent(String eventId) {
        return nativeDeleteEvent(handle, eventId);
    }

    /** B-01: Agent 真实推理链（session 三+chat+liquify——桌面同源;chat 失败
     * 返回 ERR: 前缀错误文案,UI 判型分流禁伪回复）。 */
    public String agentSessionCreate() { return nativeAgentSessionCreate(handle); }
    public boolean agentSessionKill(String sessionId, String reason) {
        return nativeAgentSessionKill(handle, sessionId, reason);
    }
    public String agentSessionStatus(String sessionId) { return nativeAgentSessionStatus(handle, sessionId); }
    public String agentChat(String sessionId, String messagesJson) { return nativeAgentChat(handle, sessionId, messagesJson); }
    public String aiLiquifyList() { return nativeAiLiquifyList(handle); }
    public String aiLiquifyCommit(String proposalId, String selectedJson) {
        return nativeAiLiquifyCommit(handle, proposalId, selectedJson);
    }

    /** A-04: 书签四命令（同桌面 cmd_bookmark_*;list 含死链 stale 态）。 */
    public String bookmarkAdd(String bookmarkJson) { return nativeBookmarkAdd(handle, bookmarkJson); }
    public String bookmarkList() { return nativeBookmarkList(handle); }
    public String bookmarkRemove(String id) { return nativeBookmarkRemove(handle, id); }
    public String bookmarkReorder(String idsJson, String titlePatch) {
        return nativeBookmarkReorder(handle, idsJson, titlePatch == null ? "" : titlePatch);
    }

    /** A-09: 高级搜索 JSON（hits+warnings+elapsed;失败空串——fail-closed 惯例）。 */
    public String advancedSearch(String query) {
        /* F-08 段③: 旧签名保持（无模式=纯 BM25）——向后兼容 */
        return nativeAdvancedSearch(handle, query, null);
    }

    /** F-08 段③: 高级搜索（mode=null 纯 BM25;mode="hybrid" 移动侧无向量建置→
     * 降级 BM25+warnings 显式提示——同桌面降级语义,禁静默假语义）。 */
    public String advancedSearch(String query, String mode) {
        return nativeAdvancedSearch(handle, query, mode);
    }

    /** C-02: NL 日期多词预览 JSON（chip 群;桌面 cmd_preview_due_multi 同源;失败 "[]"）。 */
    public String previewDueMulti(String text) {
        return nativePreviewDueMulti(handle, text);
    }

    /** A-05: 块引用解析 JSON（status 三态 ok/not_found/locked;桌面同源）。 */
    public String blockRef(String noteId, String anchor) {
        return nativeBlockRef(handle, noteId, anchor);
    }

    /** A-05: 面包屑 JSON（{id,title}[] 双端共用 VM;失败空串）。 */
    public String breadcrumb(String noteId) {
        return nativeBreadcrumb(handle, noteId);
    }

    /** A-08: 任务全量镜像同步（差集删除;成功 "{written}/{deleted}",失败空串）。 */
    public String taskSync(String tasksJson) {
        return nativeTaskSync(handle, tasksJson);
    }

    /** A-08: CalendarVm JSON（events+tasks 全量——双端同一 VM）。失败空串。 */
    public String calendarVm() {
        return nativeCalendarVm(handle);
    }

    /** F-11: 插件市场列表 JSON（PluginListing 数组;空注册表 "[]"）。 */
    public String marketplaceList() {
        return nativeMarketplaceList(handle);
    }

    /** F-11: 单条目 JSON;缺 id 返空串。 */
    public String marketplaceGet(String id) {
        return nativeMarketplaceGet(handle, id);
    }

    /** F-01: 发布防护四方法（JSON 面——显式 error 非静默）。 */
    public String publishIntentJson(String noteId) {
        return nativePublishIntent(handle, noteId);
    }

    public String publishCommitJson(String tokenJson) {
        return nativePublishCommit(handle, tokenJson);
    }

    public String publishStateJson(String noteId) {
        return nativePublishState(handle, noteId);
    }

    public void publishUnpublish(String noteId) {
        nativePublishUnpublish(handle, noteId);
    }

    /** A-08: 任务改期（TaskRescheduled 事件;newDue 空串=清除截止）。 */
    public boolean taskReschedule(String taskId, String newDue) {
        return nativeTaskReschedule(handle, taskId, newDue);
    }

    /** F-03: 写依赖边（返回 "ok" 或可读错误——自依赖/成环路径）。 */
    public String taskSetDependency(String taskId, String dependsOn) {
        return nativeTaskSetDependency(handle, taskId, dependsOn);
    }

    /** F-03: 移除依赖边（幂等;返回 "ok" 或错误消息）。 */
    public String taskRemoveDependency(String taskId, String dependsOn) {
        return nativeTaskRemoveDependency(handle, taskId, dependsOn);
    }

    /** F-03: 前置依赖列表 JSON（无边 "[]"）。 */
    public String taskGetDependencies(String taskId) {
        return nativeTaskGetDependencies(handle, taskId);
    }

    /**
     * C-13: 附件读取 base64 通道（移动 WebView 无法 fetch file://——FFI 地基）。
     * 返回 JSON DTO（与桌面 cmd_read_attachment 同构）;失败/未装配/超限空串。
     * rangeStart/len &lt;=0 = 全量（Option 缺省约定——文本分片走显式正值）。
     */
    public String readAttachmentBase64(String attachmentId, long rangeStart, long rangeLen) {
        return nativeReadAttachmentBase64(handle, attachmentId, rangeStart, rangeLen);
    }


    /** 范围查询 [fromMs, toMs)——事件与区间有交叠即命中。错误降级空列表。 */
    public java.util.List<EventItem> queryEvents(long fromMs, long toMs) {
        String json = nativeQueryEvents(handle, fromMs, toMs);
        java.util.List<EventItem> out = new java.util.ArrayList<>();
        if (json == null) return out;
        try {
            org.json.JSONArray arr = new org.json.JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                out.add(parseEvent(arr.getJSONObject(i)));
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private static native String nativeListTrashed(long handle);
    private static native boolean nativeRestoreNote(long handle, String noteId);
    private static native boolean nativePurgeNote(long handle, String noteId);
    private static native int nativePurgeExpired(long handle, long days);
    private static native String nativeListEvents(long handle);
    private static native String nativeUpsertEvent(long handle, String eventJson);
    private static native boolean nativeDeleteEvent(long handle, String eventId);
    private static native String nativeQueryEvents(long handle, long fromMs, long toMs);
    // A-08: task 域 + CalendarVm JNI 声明（Rust 侧 Java_com_aurora_note_UniffiAppCore_native*）
    private static native String nativeTaskSync(long handle, String tasksJson);
    private static native String nativeAdvancedSearch(long handle, String query, String mode);
    private static native String nativePreviewDueMulti(long handle, String text);
    private static native String nativeBlockRef(long handle, String noteId, String anchor);
    private static native String nativeBreadcrumb(long handle, String noteId);
    private static native String nativeBookmarkAdd(long handle, String bookmarkJson);
    private static native String nativeAgentSessionCreate(long handle);
    private static native boolean nativeAgentSessionKill(long handle, String session, String reason);
    private static native String nativeAgentSessionStatus(long handle, String session);
    private static native String nativeAgentChat(long handle, String session, String messages);
    private static native String nativeAiLiquifyList(long handle);
    private static native String nativeAiLiquifyCommit(long handle, String proposal, String selected);
    private static native String nativeBookmarkList(long handle);
    private static native String nativeBookmarkRemove(long handle, String id);
    private static native String nativeBookmarkReorder(long handle, String idsJson, String titlePatch);
    private static native String nativeCalendarVm(long handle);

    private static native String nativeMarketplaceList(long handle);

    private static native String nativeMarketplaceGet(long handle, String id);

    private static native String nativePublishIntent(long handle, String noteId);

    private static native String nativePublishCommit(long handle, String tokenJson);

    private static native String nativePublishState(long handle, String noteId);

    private static native void nativePublishUnpublish(long handle, String noteId);
    private static native String nativeReadAttachmentBase64(long handle, String attachmentId, long rangeStart, long rangeLen); // C-13
    private static native boolean nativeTaskReschedule(long handle, String taskId, String newDue);
    // F-03: 任务依赖三方法（错误消息走返回串——"ok"=成功）
    private static native String nativeTaskSetDependency(long handle, String taskId, String dependsOn);
    private static native String nativeTaskRemoveDependency(long handle, String taskId, String dependsOn);
    private static native String nativeTaskGetDependencies(long handle, String taskId);
    private static native String nativeCreateNote(long handle, String title);
    private static native int nativeListNotesCount(long handle);
    private static native String[] nativeGetNote(long handle, int index);
    private static native int nativeSearchCount(long handle, String query);
    private static native Object[] nativeGetSearchResult(long handle, int index, String query);
    private static native int nativeDeleteNote(long handle, String noteId);
    private static native String nativeSetNoteEncryption(long handle, String noteId, String level);

    // V30-#2 段①: 云端 AI 密钥面两 FFI（JSON 透传）
    private static native String nativeGetCloudApiKeyStatus(long handle);
    private static native String nativeSetCloudApiKey(long handle, String key);

    // V31-#1 段①: 云端 AI 端点面两 FFI（JSON 透传——反射桥 getCloudEndpoint/setCloudEndpoint 目标）
    private static native String nativeGetCloudEndpoint(long handle);
    private static native String nativeSetCloudEndpoint(long handle, String baseUrl, String model);

    // V32-#1 段①: AI 推理策略面两 FFI（JSON 透传——反射桥 getAiStrategy/setAiStrategy 目标）
    private static native String nativeGetAiStrategy(long handle);
    private static native String nativeSetAiStrategy(long handle, String strategy);

    // V32-#2 段①: 端点「测试连接」FFI（JSON 透传——反射桥 testCloudEndpoint 目标）
    private static native String nativeTestCloudEndpoint(long handle, String baseUrl, String model);

    // V33-#4 段①: 上次 AI 调用元数据 FFI（JSON 透传——反射桥 getAiLastMeta 目标）
    private static native String nativeGetAiLastMeta(long handle);
    private static native String nativeTodayFocusSummary(long handle);
    private static native int nativeIsFallback(long handle);
    private static native int nativeSaveNoteContent(long handle, String noteId, String content);
    private static native String nativeGetNoteContent(long handle, String noteId);
    private static native String nativeGetNoteSnapshot(long handle, String noteId);
    private static native int nativeSaveNoteSnapshot(long handle, String noteId, String snapshotBase64);
    private static native String nativeListSnapshots(long handle, String noteId);
    private static native String nativeGetSnapshotContent(long handle, String noteId, int version);
    private static native void nativeDestroy(long handle);
}
