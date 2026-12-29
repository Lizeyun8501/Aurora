/**
 * V31-#1 段③ → **V32-#3 壳化**（Bravo · TA 12-29 22:54「执行 V32」）: 云 AI 端点设置浮层
 * ——mobile 宿主适配（照 AiKeySheet 壳形）。表单逻辑下沉 **shared AICloudEndpointPanel**
 * （双端同源——desktop AICloudEndpointModal 内嵌同一面板;去重 ~60 行）。
 *
 * 桥: platform.getCloudEndpoint()/setCloudEndpoint(b, m)/testCloudEndpoint(b, m)（JSON 透传——
 * Err 原文可达 alert）。面板注入 Promise 形: 同步桥包装 async（面板零桥知识）。
 */
import React from 'react';
import {
  AICloudEndpointPanel,
  type CloudEndpoint,
  type ReadEndpointFn,
  type WriteEndpointFn,
  type TestEndpointFn,
} from '@aurora/ui-components';
import { platform } from '../adapters/androidPlatform';
import { I } from './primitives';

export function AiEndpointSheet({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const readEndpoint: ReadEndpointFn = async () => {
    const r = platform.getCloudEndpoint();
    return r.ok ? (r.endpoint ?? null) : null; // Err → 读取失败（不造假缺省）
  };
  const writeEndpoint: WriteEndpointFn = async (baseUrl, model) => {
    const r = platform.setCloudEndpoint(baseUrl, model);
    if (!r.ok) throw new Error(r.err ?? '保存失败');
    onSaved?.();
  };
  const testEndpoint: TestEndpointFn = async (baseUrl, model) => platform.testCloudEndpoint(baseUrl, model);

  return (
    <>
      <div className="sheet-mask" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="云端 AI 端点">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <span className="sheet-title">🌐 云端 AI 端点</span>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">{I.x}</button>
        </div>
        <div className="sheet-body">
          <p style={{ fontSize: 11, opacity: 0.7, margin: '0 0 8px' }}>
            保存即时生效；「测试连接」只探测不保存。
          </p>
          <AICloudEndpointPanel readEndpoint={readEndpoint} writeEndpoint={writeEndpoint} testEndpoint={testEndpoint} />
        </div>
      </div>
    </>
  );
}
