#!/usr/bin/env bash
# DK-17 S1 灾难恢复演练包装：备份三测试（round trip / 篡改检测 / integrity）
# 用法：bash scripts/dk17_drill.sh   （输出归档到回执引用）
set -e
cd "$(dirname "$0")/.."
source "$HOME/.cargo/env" 2>/dev/null || true
echo "== DK-17 S1 恢复演练 $(date -Is) =="
cargo test -p aurora-core backup:: -- --nocapture
cargo test -p aurora-bootstrap dk17_backup
echo "== 演练通过：备份→校验→恢复→round trip 闭环实证 =="
# O-11（2026-12-06）: RPO/RTO 实证数字面——现实规模全链计时（数字进本
# 输出 → backup-drill.yml 周 artifact 载体;--lib 限定单测二进制省盘）。
echo "== O-11 RPO/RTO 实证 $(date -Is) =="
cargo test -p aurora-bootstrap --lib o11_drill -- --nocapture
echo "== O-11 实证通过：RTO 实测数字 + RPO 触发链断言在案 =="
