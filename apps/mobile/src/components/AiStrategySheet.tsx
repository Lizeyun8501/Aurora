/**
 * V32-#1 段③（Bravo · TA 12-29 22:54「执行 V32」一元门）: 云 AI 策略设置浮层——mobile
 * 宿主适配（照 AiKeySheet 壳形）。内嵌 **shared AICloudStrategyPanel**（双端同源——
 * 三段 segment/Err 不吞/回读;桌面 AICloudStrategyModal 内嵌同一面板）。
 *
 * 桥: platform.getAiStrategy()/setAiStrategy(s)（JSON 透传——Err 原文可达 alert）。
 * 面板注入 Promise 形: 同步桥包装 async（面板零桥知识）。
 */
import React from 'react';
import { AICloudStrategyPanel, parseAiStrategy, type AiStrategy } from '@aurora/ui-components';
import { platform } from '../adapters/androidPlatform';
import { I } from './primitives';

export function AiStrategySheet({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const readStrategy = async (): Promise<AiStrategy | null> => {
    const r = platform.getAiStrategy();
    return r.ok ? parseAiStrategy(r.strategy) : null; // Err/非法串 → 读取失败（不造假缺省）
  };
  const writeStrategy = async (s: AiStrategy): Promise<void> => {
    const r = platform.setAiStrategy(s);
    if (!r.ok) throw new Error(r.err ?? '保存失败');
    onSaved?.(); // 写成功后刷 SettingsView 行
  };

  return (
    <>
      <div className="sheet-mask" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="云 AI 策略">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <span className="sheet-title">🧭 云 AI 策略</span>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">{I.x}</button>
        </div>
        <div className="sheet-body">
          <p style={{ fontSize: 11, opacity: 0.7, margin: '0 0 8px' }}>
            决定 AI 调用走本地还是云端——切换即时生效，重启保留。
          </p>
          <AICloudStrategyPanel readStrategy={readStrategy} writeStrategy={writeStrategy} />
        </div>
      </div>
    </>
  );
}
