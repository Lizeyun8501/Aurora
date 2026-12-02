/**
 * U-01 拆分⑦: 编辑器内核——EditAuroraEditor（ProseMirror 面板+工具条
 * +Loro 撤销栈+a11y R-04 正文区）。从 DesktopShell 抽离（最大单件 650 行）。
 * 依赖: ui-components 编辑器族（AuroraEditor/Breadcrumb/NoteBreadcrumb）
 * +collectOutline（壳 export——R17 遍历序单源）。
 */
import React, { useEffect, useRef, useState } from 'react';
import tokens from '../design/tokens';
import {
  focusTopLevelBlock, getCurrentFocus,
  NoteBreadcrumb, setBlockRefResolver, BLOCK_REF_OPEN_EVENT,
  MarkdownSourceEditor, useMarkdownSourceMode,
  type AuroraEditorHandle,
} from '@aurora/ui-components';
import type { InvokeFn } from './ShellAgentReview';
import { collectOutline } from './ShellInfoPanels';

/**
 * DK-05 S2 可编辑编辑器 — 共享层实体挂载（loro-prosemirror 管线）+ 块操作。
 *
 * - 内容链路：content（markdown-ish）→ mdToNodes 初始 doc；编辑产物
 *   docToMd → onPersist → cmd_update_note（禁绕过既有 command）；
 * - 防抖/flush：createAuroraEditor 内建 onSave debounce 1s（scheduleSave），
 *   unmount/切笔记 cleanup 先 flushSave()（同步）再 destroy（退出前 flush）；
 * - 块操作：共享层 EditorToolbar（heading/列表/task/code_block/undo/redo，
 *   LoroUndoPlugin 撤销栈）；onUpdate 刷新激活态（tick）；
 * - a11y（R-04 A 项·正文区）：role=textbox + aria-label + tabIndex=0 +
 *   focus 焦点环；工具条 role=toolbar 原生 button（Tab 可达 + Enter 激活）。
 */
export function EditAuroraEditor(props: {
  noteId: string;
  content: string;
  /** S3 持久化面：快照主链路 + content 双写（useDataBridge 桥接） */
  persist: {
    loadSnapshot: (noteId: string) => Promise<string | null>;
    saveSnapshot: (noteId: string, b64: string) => Promise<void>;
    saveContent: (noteId: string, content: string) => Promise<void>;
  };
  /** DK-编辑器补全：全库标题候选（cmd_wiki_link_titles 聚合，EditorPane 供给） */
  wikiTitles?: string[];
  /** A-05: invoke 通道（块引用解析/面包屑——mock 模式 null=组件自降级） */
  invoke: InvokeFn | null;
  /** A-05: 跳转源笔记（块引用卡「跳转源块」+ 面包屑级跳转——宿主路由）。 */
  onOpenNote: (noteId: string) => void;
}) {
  const { noteId, content, persist, wikiTitles, invoke, onOpenNote } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState(false);
  const [view, setView] = useState<import('prosemirror-view').EditorView | null>(null);
  // A-03: 源码模式——handle ref（flushSave 通道）+ 状态机（apply 经 WritePath）
  const editorHandleRef = useRef<import('@aurora/ui-components').AuroraEditorHandle | null>(null);
  const src = useMarkdownSourceMode(view, {
    onCommit: () => {
      editorHandleRef.current?.flushSave();
    },
  });
  // A-03: Mod+/ 跨组件通道（源码态=放弃改动;块视图态=进入源码快照）
  useEffect(() => {
    const onToggle = (): void => {
      if (src.sourceMode) src.discard();
      else src.enter();
    };
    window.addEventListener('aurora:toggle-source-mode', onToggle);
    return () => window.removeEventListener('aurora:toggle-source-mode', onToggle);
  });
  const [tick, setTick] = useState(0);
  const [Toolbar, setToolbar] = useState<React.ComponentType<{ view: import('prosemirror-view').EditorView | null; tick: number }> | null>(null);
  const persistRef = useRef(persist);
  persistRef.current = persist;
  /* ── A-05: 块引用+面包屑 ──────────────────────────────
   * resolver 模块级单次注入（mock=null 未注入态:嵌入卡显式提示,不空白）;
   * doc-refresh 桥: Tauri 'aurora:doc-updated'（保存路径广播——多窗口
   * A-10 场景引用卡 1s 内增量刷新）→ DOM CustomEvent;
   * open-note 桥: 嵌入卡「跳转源块」→ 宿主路由 onOpenNote。 */
  useEffect(() => {
    if (!invoke) return;
    setBlockRefResolver(async (nid, anchor) => {
      try {
        const r = (await invoke('cmd_resolve_block_ref', {
          noteId: nid,
          anchor: anchor ?? null,
        })) as { status: 'ok' | 'not_found' | 'locked'; title?: string; section_md?: string };
        return r;
      } catch {
        return { status: 'not_found' } as const;
      }
    });
  }, [invoke]);
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const tauri = await import('@tauri-apps/api/event');
        if (cancelled) return;
        unlisten = await tauri.listen<string>('aurora:doc-updated', (e) => {
          window.dispatchEvent(
            new CustomEvent('aurora:doc-refresh', { detail: { noteId: e.payload } }),
          );
        });
      } catch {
        /* mock 模式无 Tauri 宿主——桥不建（组件态自持） */
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
  useEffect(() => {
    const onOpen = (e: Event): void => {
      const d = (e as CustomEvent<{ noteId: string; anchor?: string | null }>).detail;
      if (d?.noteId) onOpenNote(d.noteId);
    };
    window.addEventListener(BLOCK_REF_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(BLOCK_REF_OPEN_EVENT, onOpen);
  }, [onOpenNote]);
  const [crumbs, setCrumbs] = useState<{ id: string; title: string }[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setCrumbs(null);
    if (!invoke) return () => { cancelled = true; };
    void invoke('cmd_breadcrumb', { noteId })
      .then((c) => {
        if (!cancelled) setCrumbs(c as { id: string; title: string }[]);
      })
      .catch(() => {
        if (!cancelled) setCrumbs(null);
      });
    return () => { cancelled = true; };
  }, [invoke, noteId]);
  /* ── R10：块操作工具条（block handle menu）──────────────────────
   * hover 顶层块左侧显把手「⠿」，点开菜单：转 H2/H3/正文、删除块、聚焦块。
   * 纯 tr 手写（setNodeMarkup/delete），零新依赖。idx=host 直接子元素序
   * （PM 顶层块 DOM=host 直接子——focusBlock 为 node deco 不插顶层节点）。
   * blockMenu 记 idx+锚点坐标（fixed 浮层）；置 null 关。 */
  const [hoverBlock, setHoverBlock] = useState<{ idx: number; top: number } | null>(null);
  const [blockMenu, setBlockMenu] = useState<{ idx: number; top: number } | null>(null);
  const hostOver = (e: React.MouseEvent) => {
    if (blockMenu) return;
    const host = hostRef.current;
    const el = e.target as HTMLElement | null;
    if (!el || !host || !host.contains(el)) {
      setHoverBlock(null);
      return;
    }
    // 爬父链到 host 直接子（PM 顶层块 DOM）
    let top: HTMLElement | null = el;
    while (top && top.parentElement && top.parentElement !== host) {
      top = top.parentElement;
    }
    if (!top || top.parentElement !== host) {
      setHoverBlock(null);
      return;
    }
    const idx = Array.from(host.children).indexOf(top);
    if (idx < 0) {
      setHoverBlock(null);
      return;
    }
    setHoverBlock({ idx, top: top.offsetTop });
  };
  /* 顶层块 pos 定位：doc 内首块起点 pos=1，前序块 nodeSize 累加 */
  const topLevelRange = (idx: number): { pos: number; size: number } | null => {
    if (!view) return null;
    const doc = view.state.doc;
    if (idx >= doc.childCount) return null;
    let pos = 1;
    for (let i = 0; i < idx; i++) pos += doc.child(i).nodeSize;
    return { pos, size: doc.child(idx).nodeSize };
  };
  const runBlockCmd = (fn: (tr: import('prosemirror-state').Transaction, v: import('prosemirror-view').EditorView) => void) => {
    if (!view) return;
    const tr = view.state.tr;
    fn(tr, view);
    view.dispatch(tr);
    setBlockMenu(null);
    setHoverBlock(null);
  };
  const blockMenuItem = (label: string, fn: (tr: import('prosemirror-state').Transaction, v: import('prosemirror-view').EditorView, range: { pos: number; size: number }) => void) => (
    <button
      key={label}
      onClick={() => {
        const r = blockMenu ? topLevelRange(blockMenu.idx) : null;
        if (!r) return;
        runBlockCmd((tr, v) => fn(tr, v, r));
      }}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        padding: '5px 10px',
        fontSize: 12,
        color: tokens.color.fgPrimary,
        background: 'transparent',
        border: 'none',
        borderRadius: 6,
        cursor: 'pointer',
        minHeight: tokens.a11y.minTouchTarget,
      }}
    >
      {label}
    </button>
  );
  /* ── DK-编辑器补全（[[ 触发 wiki 链接标题补全）────────────────────
   * 触发：光标前 80 字符窗内最近 `[[` 且其后至光标无 `]]`/换行 → 弹浮层；
   * 过滤 v1：精确子串（大小写不敏感）——模糊匹配另批；
   * 键盘：↑↓ 移动 / Enter 插入 [[title]]（替换 [[+已输入前缀）/ Esc 关；
   * 点击插入同款（onMouseDown preventDefault 保编辑器焦点）；
   * 失焦/删除 `[[` 即关（浮层不阻塞输入）；alias 编辑态不触发（v1）。 */
  // trigger：'[['=wiki 补全（插入 [[title]]）；'@'=提及（DK-3.6 v1——
  // 同浮层同产物 [[title]]（Notion @=页面链接语义，Aurora 等价 wikilink），
  // 仅触发符不同；插入时回吃 @ 字符。@ 需词首（前字符为空白/行首）防 email 误触。
  const [ac, setAc] = useState<{ prefix: string; from: number; items: string[]; sel: number; trigger: '[[' | '@' } | null>(null);
  const acRef = useRef(ac);
  acRef.current = ac;
  const titlesRef = useRef(wikiTitles);
  titlesRef.current = wikiTitles ?? [];

  /** 光标窗扫描 → 浮层态（null=关）。onUpdate/keyup 双路驱动。 */
  const detectAutocomplete = (v: import('prosemirror-view').EditorView) => {
    const { from, empty } = v.state.selection;
    if (!empty) {
      setAc(null);
      return;
    }
    const text = v.state.doc.textBetween(Math.max(0, from - 80), from, '\n', '\n');
    // DK-3.6：@ 提及触发——词首 @（前字符为空白/行首）+其后无空白/换行。
    // 优先级：R2-0 修复——@ 仅在 [[ 不存在或已闭合时触发；未闭合 [[
    // 存续期间 @ 让位（否则「[[未闭合 @提」内插入 [[title]] 产生嵌套损坏）。
    const at = text.lastIndexOf('@');
    const open = text.lastIndexOf('[[');
    const openClosed = open < 0 || text.slice(open + 2).includes(']');
    if (at >= 0 && at > open && openClosed && !text.slice(at + 1).includes('\n')) {
      const before = at === 0 ? ' ' : text[at - 1];
      if (/\s/.test(before)) {
        const prefix = text.slice(at + 1);
        const q = prefix.toLowerCase();
        const items = (titlesRef.current ?? []).filter((t) => t.toLowerCase().includes(q)).slice(0, 8);
        // from - prefix.length - 1 = @ 字符位置（插入时回吃）
        setAc({ prefix, from: from - prefix.length - 1, items, sel: 0, trigger: '@' });
        return;
      }
    }
    if (open < 0) {
      setAc(null);
      return;
    }
    const tail = text.slice(open + 2);
    if (tail.includes(']') || tail.includes('\n')) {
      setAc(null); // 闭合/换行——编辑既有链接或跨块：不触发（alias v1 边界）
      return;
    }
    const prefix = tail;
    const q = prefix.toLowerCase();
    const items = (titlesRef.current ?? []).filter((t) => t.toLowerCase().includes(q)).slice(0, 8);
    setAc({ prefix, from: from - prefix.length, items, sel: 0, trigger: '[[' });
  };

  /** 插入 [[title]]（替换 [[+前缀起点到光标）——键盘 Enter 与点击同款 */
  const insertCompletion = (title: string) => {
    const v = view;
    const cur = acRef.current;
    if (!v || !cur) return;
    // 替换起点：[[ 分支=[[ 处；@ 分支=detect 已把 from 设为 @ 字符位置
    // （统一语义——from 起替换到光标，@ 与前缀一并吃掉）
    v.dispatch(v.state.tr.insertText(`[[${title}]]`, cur.from, v.state.selection.from));
    v.focus();
    setAc(null);
  };

  /** 浮层键盘路由（capture——↑↓/Enter/Esc 在浮层开时优先于编辑器默认） */
  const onAcKeyDown = (e: React.KeyboardEvent) => {
    const cur = acRef.current;
    if (!cur) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      const n = cur.items.length;
      if (n > 0) setAc({ ...cur, sel: (cur.sel + d + n) % n });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (cur.items.length > 0) insertCompletion(cur.items[cur.sel]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setAc(null);
    }
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let handle: AuroraEditorHandle | null = null;
    let cancelled = false;
    (async () => {
      const { createAuroraEditor, docToMd, mdToNodes, EditorToolbar: ET, loroDocFromBase64, bytesToBase64 } = await import('@aurora/ui-components');
      const { LoroDoc } = await import('loro-crdt');
      setToolbar(() => ET);
      if (cancelled || !hostRef.current) return;
      // S4 快照主链路（含降级加固）：编辑器快照恢复（loro import → LoroSync
      // 初始同步渲染）；快照缺失**或损坏**（非法 base64 / 版本不兼容 import
      // throw）一律降级 S2 md 灌入（content 文本兜底，编辑器不白屏）。
      // 快照与 content 文本双写（内核 WritePath 通路不破坏，搜索/导出仍可用）。
      let loroDoc: import('loro-crdt').LoroDoc;
      let restored = false;
      try {
        const snapshot = await persistRef.current.loadSnapshot(noteId);
        if (snapshot) {
          loroDoc = loroDocFromBase64(snapshot);
          restored = true;
        } else {
          loroDoc = new LoroDoc();
        }
      } catch (e) {
        // S4 降级路径：快照损坏不致命——content 文本兜底（回执 S4-1）
        console.warn('editor snapshot restore failed, fallback to content text', e);
        loroDoc = new LoroDoc();
      }
      handle = createAuroraEditor(host, {
        loroDoc,
        noteId, /* A-10: 跨重挂载 selection 恢复（窗口重开/旋转边界） */
        onSave: () => {
          // debounce 1s 到期（或 flushSave）——快照主链路 + content 双写
          if (!handle) return;
          (window as unknown as { __auroraDirty?: boolean }).__auroraDirty = false; /* A-10: persist 完成→dirty 清（快照+md 双写落盘） */
          persistRef.current.saveSnapshot(
            noteId,
            bytesToBase64((handle.doc as any).export({ mode: 'snapshot' }) as Uint8Array),
          );
          persistRef.current.saveContent(noteId, docToMd(handle.view.state.doc));
        },
        onUpdate: () => {
          (window as unknown as { __auroraDirty?: boolean }).__auroraDirty = true; /* A-10: 编辑未 persist=dirty（onSave 清;关闭确认消费） */
          setTick((t) => t + 1); // 工具条激活态刷新
          // DK-编辑器补全：文档变更后光标窗重扫（[[ 触发/失配即关）
          detectAutocomplete(handle!.view);
          // R17：大纲实时同步（每变更派——headings 小数组，面板局部重渲染）
          window.dispatchEvent(
            new CustomEvent('aurora:outline-sync', {
              detail: { headings: collectOutline(handle!.view.state.doc) },
            }),
          );
        },
      });
      const v = handle.view;
      if (!restored) {
        // 降级：markdown-ish → 初始 doc（LoroSync 初始同步前写入，双方收敛一致）
        const nodes = mdToNodes(v.state.schema, content);
        if (nodes.length) {
          v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, nodes));
        }
      }
      editorHandleRef.current = handle;
      if (!cancelled) setView(v);
      // R17：创建完成即派初始大纲（OutlinePanel 未打开时无消费方——零成本）
      window.dispatchEvent(
        new CustomEvent('aurora:outline-sync', { detail: { headings: collectOutline(v.state.doc) } }),
      );
    })().catch((e) => console.error('EditAuroraEditor init failed', e));
    return () => {
      cancelled = true;
      setView(null);
      editorHandleRef.current = null;
      // 退出前 flush：同步序列化落库（切笔记/unmount 语义），再销毁
      try {
        handle?.flushSave();
      } catch { /* 初始同步未完成时无内容可flush */ }
      handle?.destroy();
    };
  }, [noteId, content]);

  /* R16：大纲跳转——OutlinePanel（InfoPanelTabs）派 CustomEvent，
   * 此处按 doc 第 index 个 heading 定位滚动（TextSelection.near 防
   * 叶子节点空位；scrollIntoView 滚动视口）。view 经 ref 取最新
   * （effect 依赖空数组——setState updater 内不跑副作用）。 */
  const outlineViewRef = useRef<import('prosemirror-view').EditorView | null>(null);
  /* R17 大纲实时化：文档变更/创建/request 时派 sync（headings 快照）。
   * dispatchEvent 同步语义——OutlinePanel mount 的 request 同帧应答。 */
  useEffect(() => {
    const sync = (): void => {
      const v = outlineViewRef.current;
      if (!v) return;
      window.dispatchEvent(
        new CustomEvent('aurora:outline-sync', { detail: { headings: collectOutline(v.state.doc) } }),
      );
    };
    const onRequest = (): void => sync();
    window.addEventListener('aurora:outline-request', onRequest);
    return () => window.removeEventListener('aurora:outline-request', onRequest);
  }, []);
  useEffect(() => {
    const onJump = (e: Event): void => {
      const v = outlineViewRef.current;
      const idx = (e as CustomEvent<{ index?: number }>).detail?.index;
      if (!v || typeof idx !== 'number' || idx < 0) return;
      // prosemirror-state 运行时按需取（本组件零静态 import 风格——保持）
      void import('prosemirror-state').then(({ TextSelection }) => {
        let n = -1;
        let target: number | null = null;
        v.state.doc.descendants((node, pos) => {
          if (node.type.name === 'heading') {
            n += 1;
            if (n === idx) {
              target = pos;
              return false;
            }
          }
          return true;
        });
        if (target !== null) {
          const $pos = v.state.doc.resolve(target);
          v.dispatch(
            v.state.tr.setSelection(TextSelection.near($pos)).scrollIntoView(),
          );
          v.focus();
        }
      });
    };
    window.addEventListener('aurora:outline-jump', onJump);
    return () => window.removeEventListener('aurora:outline-jump', onJump);
  }, []);
  useEffect(() => {
    outlineViewRef.current = view;
  }, [view]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
      {/* 桌面工具条样式 — className 与共享层 EditorToolbar 对齐（mobile.css 桌面等价，
          token 单一事实源） */}
      <style>{`
        .editor-toolbar { display: flex; align-items: center; gap: 2px;
          padding: 4px 0; overflow-x: auto; scrollbar-width: none; }
        .editor-toolbar::-webkit-scrollbar { display: none; }
        .tb-btn { min-width: 32px; height: 32px; display: flex; align-items: center;
          justify-content: center; border: none; border-radius: 6px;
          background: transparent; color: ${tokens.color.fgSecondary};
          font-size: 14px; cursor: pointer; }
        .tb-btn:hover { background: ${tokens.color.bgElevated}; }
        .tb-btn.active { background: ${tokens.color.accentFocus}22;
          color: ${tokens.color.accentFocus}; font-weight: 600; }
        .tb-sep { flex: 0 0 1px; height: 18px; margin: 0 6px;
          background: ${tokens.color.fgDisabled}; }
        .ProseMirror { outline: none; min-height: 120px; }
      `}</style>
      {/* 块操作工具条（共享层实体）：heading 升降级/列表/task/code_block/undo/redo；
          原生 button — Tab 可达 + Enter/Space 激活（R-04 键盘全操作路径） */}
      {crumbs && crumbs.length > 0 && (
        <NoteBreadcrumb crumbs={crumbs} onSelect={(id) => onOpenNote(id)} />
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {view && Toolbar && !src.sourceMode && <Toolbar view={view} tick={tick} />}
        {view && (
          <button
            type="button"
            aria-pressed={src.sourceMode}
            aria-label="源码模式"
            title="源码模式（Mod+/）"
            onClick={() => (src.sourceMode ? src.discard() : src.enter())}
            style={{
              fontSize: 11,
              padding: '2px 10px',
              borderRadius: 999,
              border: '1px solid rgba(88,166,255,0.4)', /* u02-allow: 链接蓝系 alpha */
              background: src.sourceMode ? 'rgba(88,166,255,0.32)' : 'rgba(88,166,255,0.12)', /* u02-allow: 链接蓝系 alpha */
              color: tokens.color.accentPrimaryBright,
              cursor: 'pointer',
              marginLeft: 'auto',
            }}
          >
            {'</>'} 源码
          </button>
        )}
      </div>
      {view && src.sourceMode && (
        <MarkdownSourceEditor
          initialMd={src.sourceMd}
          onApply={(md) => {
            const ok = src.apply(md);
            if (ok !== false) {
              /* A-10 补:应用成功→源码脏清（dirty 链由 persist onSave 再兜底） */
              (window as unknown as { __auroraSrcDirty?: boolean }).__auroraSrcDirty = false;
            }
            return ok;
          }}
          onDiscard={() => {
            src.discard();
            (window as unknown as { __auroraSrcDirty?: boolean }).__auroraSrcDirty = false;
          }}
          onDirty={() => {
            /* A-10 补:未提交源码态编辑=脏（关窗确认消费——禁静默丢弃,工单原文） */
            (window as unknown as { __auroraSrcDirty?: boolean }).__auroraSrcDirty = true;
          }}
          error={src.sourceError}
        />
      )}
      {/* DK-编辑器补全浮层：相对宿主定位（coordsAtPos 光标锚 v1=容器顶部
          定条——不追光标简化，诚实边界）；键盘 capture 路由见 onAcKeyDown */}
      {ac !== null && (
        <div
          role="listbox"
          aria-label="wiki 链接标题补全"
          onKeyDownCapture={onAcKeyDown}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 30,
            border: '1px solid rgba(255,255,255,0.14)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
            borderRadius: tokens.radius.lg,
            background: tokens.color.bgElevated,
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)', /* u02-allow: 黑色系阴影 alpha */
            padding: tokens.spacing.sm,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            maxHeight: 240,
            overflowY: 'auto',
          }}
        >
          <p style={{ margin: `0 0 ${tokens.spacing.xs}px`, fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
            链接到…（↑↓ 选择 · Enter 插入 · Esc 关闭）
          </p>
          {ac.items.length === 0 ? (
            <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.fgSecondary }}>
              无匹配标题
            </p>
          ) : (
            ac.items.map((t, i) => (
              <button
                key={t}
                role="option"
                aria-selected={i === ac.sel}
                onMouseDown={(e) => {
                  e.preventDefault(); // 保编辑器焦点——浮层点击不夺焦
                  insertCompletion(t);
                }}
                style={{
                  background: i === ac.sel ? tokens.color.bgSurface : 'transparent',
                  color: tokens.color.fgPrimary,
                  border: 'none',
                  borderRadius: tokens.radius.md,
                  padding: `${tokens.spacing.xs}px ${tokens.spacing.sm}px`,
                  fontSize: tokens.typography.body.size,
                  cursor: 'pointer',
                  textAlign: 'left',
                  minHeight: tokens.a11y.minTouchTarget,
                }}
              >
                [[{t}]]
              </button>
            ))
          )}
        </div>
      )}
      {/* DK-Zoom / R8：块级聚焦钮——selection 所在顶层块弱化其余块（可再点退出/换块） */}
      {view && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
          <button
            onClick={() => {
              if (!view) return;
              const { $from } = view.state.selection;
              if ($from.depth < 1) {
                focusTopLevelBlock(view, null); // 文档级选区=退出
                return;
              }
              focusTopLevelBlock(view, $from.before(1));
            }}
            style={{
              fontSize: 11,
              padding: '2px 10px',
              borderRadius: 999,
              border: `1px solid ${getCurrentFocus(view) != null ? 'rgba(88,166,255,0.55)' : 'rgba(255,255,255,0.14)'}`, /* u02-allow: 链接蓝系 alpha */
              background: getCurrentFocus(view) != null ? 'rgba(88,166,255,0.12)' : 'transparent', /* u02-allow: 链接蓝系 alpha */
              color: getCurrentFocus(view) != null ? tokens.color.accentPrimaryBright : tokens.color.fgSecondary,
              cursor: 'pointer',
            }}
            title="聚焦光标所在顶层块（其余弱化；再点退出）"
          >
            {getCurrentFocus(view) != null ? '⌖ 退出聚焦' : '⌖ 聚焦块'}
          </button>
        </div>
      )}
      {/* R10：块把手+块操作菜单——host 包 relative 容器，把手浮在块左侧 */}
      <div style={{ position: 'relative' }} onMouseLeave={() => !blockMenu && setHoverBlock(null)}>
        {view && (hoverBlock || blockMenu) && (
          <button
            onClick={() =>
              setBlockMenu(blockMenu ? null : (hoverBlock ?? blockMenu))
            }
            onMouseEnter={() => hoverBlock === null && blockMenu && setHoverBlock(blockMenu)}
            style={{
              position: 'absolute',
              left: -26,
              top: (blockMenu ?? hoverBlock)?.top ?? 0,
              width: 22,
              height: 22,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: tokens.color.fgDisabled,
              cursor: 'grab',
              fontSize: 13,
              lineHeight: 1,
            }}
            title="块操作"
          >
            ⠿
          </button>
        )}
        {view && blockMenu && (
          <div
            style={{
              position: 'absolute',
              left: -26,
              top: blockMenu.top + 26,
              minWidth: 132,
              background: tokens.color.bgElevated,
              border: '1px solid rgba(255,255,255,0.14)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              borderRadius: tokens.radius.md,
              boxShadow: '0 8px 24px rgba(0,0,0,0.45)', /* u02-allow: 黑色系阴影 alpha */
              zIndex: 55,
              padding: 4,
            }}
          >
            {blockMenuItem('转为标题 2', (tr, v, rg) =>
              tr.setNodeMarkup(rg.pos, v.state.schema.nodes.heading, { level: 2 }),
            )}
            {blockMenuItem('转为标题 3', (tr, v, rg) =>
              tr.setNodeMarkup(rg.pos, v.state.schema.nodes.heading, { level: 3 }),
            )}
            {blockMenuItem('转为正文', (tr, v, rg) =>
              tr.setNodeMarkup(rg.pos, v.state.schema.nodes.paragraph, null),
            )}
            {blockMenuItem('聚焦此块', (_tr, v, rg) => focusTopLevelBlock(v, rg.pos))}
            {blockMenuItem('删除块', (tr, _v, rg) => tr.delete(rg.pos, rg.pos + rg.size))}
          </div>
        )}
        <div
        ref={hostRef}
        role="textbox"
        aria-multiline="true"
        aria-label="笔记正文"
        tabIndex={0}
        hidden={src.sourceMode}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          outline: 'none',
          ...(focused
            ? {
                outline: `${tokens.a11y.focusRingWidth}px solid ${tokens.color.accentFocus}`,
                outlineOffset: 2,
              }
            : {}),
          cursor: 'text',
        }}
        onMouseOver={hostOver}
      />
      </div>
    </div>
  );
}

